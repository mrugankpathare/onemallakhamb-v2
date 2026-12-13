import { Link } from 'react-router-dom';

export function Placeholder({ title }: { title: string }) {
  return (
    <div className="stack">
      <h1>{title}</h1>
      <p>
        <Link to="/">Back to competitions</Link>
      </p>
    </div>
  );
}
