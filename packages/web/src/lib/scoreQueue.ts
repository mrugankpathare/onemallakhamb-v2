/**
 * Offline-first score saving. Every save goes into a queue kept in localStorage, so a scorer's
 * tablet keeps working when venue Wi-Fi drops. The queue is sent in order whenever the browser
 * is online. A conflict (someone else changed the score) stops that item and asks the scorer.
 */
import { useSyncExternalStore } from 'react';
import type { Apparatus, Roles, ScoreDoc, ScoreInputs, Stage } from '@onemallakhamb/scoring';
import { ActionError, saveScore } from './actions';

export interface PendingScore {
  key: string; // compId/entryId/stage/app, so a newer save of the same score replaces an older one
  compId: string;
  entryId: string;
  athleteName: string;
  stage: Stage;
  apparatus: Apparatus;
  inputs: ScoreInputs;
  baseVersion: number;
  force?: boolean;
  queuedAt: number;
  status: 'waiting' | 'conflict' | 'error';
  message?: string;
  current?: ScoreDoc;
}

const STORAGE_KEY = 'om.pendingScores.v1';
let roles: Roles = {};
/** The scoring console passes the signed-in person's roles for friendlier refusal messages. */
export function setQueueRoles(r: Roles) {
  roles = r;
}

let queue: PendingScore[] = load();
const listeners = new Set<() => void>();
let flushing = false;

function load(): PendingScore[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
  } catch {
    return [];
  }
}
function save(next: PendingScore[]) {
  queue = next;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  listeners.forEach((l) => l());
}

export function enqueueScore(p: Omit<PendingScore, 'key' | 'queuedAt' | 'status'>) {
  const key = `${p.compId}/${p.entryId}/${p.stage}/${p.apparatus}`;
  save([...queue.filter((q) => q.key !== key), { ...p, key, queuedAt: Date.now(), status: 'waiting' }]);
  void flush();
}

/** Scorer chose to overwrite after a conflict warning. */
export function overwrite(key: string) {
  save(queue.map((q) => (q.key === key ? { ...q, status: 'waiting', force: true, message: undefined } : q)));
  void flush();
}

/** Scorer chose to keep the other person's score. */
export function discard(key: string) {
  save(queue.filter((q) => q.key !== key));
}

export async function flush() {
  if (flushing || !navigator.onLine) return;
  flushing = true;
  try {
    for (const item of [...queue]) {
      if (item.status !== 'waiting') continue;
      try {
        await saveScore(
          {
            compId: item.compId,
            entryId: item.entryId,
            stage: item.stage,
            apparatus: item.apparatus,
            inputs: item.inputs,
            baseVersion: item.baseVersion,
            force: item.force,
          },
          roles,
        );
        save(queue.filter((q) => q.key !== item.key || q.queuedAt !== item.queuedAt));
      } catch (e) {
        if (!(e instanceof ActionError) || /offline/.test(e.message)) {
          break; // network trouble: keep everything and retry later
        }
        const err = e;
        const conflict = err.details?.conflict === true;
        save(
          queue.map((q) =>
            q.key === item.key
              ? { ...q, status: conflict ? 'conflict' : 'error', message: err.message, current: err.details?.current }
              : q,
          ),
        );
      }
    }
  } finally {
    flushing = false;
  }
}

window.addEventListener('online', () => void flush());
setInterval(() => void flush(), 15_000);

export function usePendingScores(): PendingScore[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => queue,
  );
}
