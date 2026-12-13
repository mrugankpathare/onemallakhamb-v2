import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

/** Call a server function and return its data; errors carry the server's plain-language message. */
export async function call<Req, Res = { ok: boolean }>(name: string, data: Req): Promise<Res> {
  const res = await httpsCallable<Req, Res>(functions, name)(data);
  return res.data;
}
