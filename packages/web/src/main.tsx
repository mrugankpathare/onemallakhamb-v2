import { StrictMode } from 'react';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { Layout } from './routes/Layout';
import { Lobby } from './routes/Lobby';
import { Competition } from './routes/Competition';
import { GroupLeaderboard } from './routes/GroupLeaderboard';
import { Placeholder } from './routes/Placeholder';
import { ScoringConsole } from './routes/ScoringConsole';
import { AuthProvider } from './lib/auth';
import { Setup } from './routes/Setup';
import { Register } from './routes/Register';
import { Admin } from './routes/Admin';

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Lobby /> },
      { path: '/c/:compId', element: <Competition /> },
      { path: '/c/:compId/:groupId', element: <GroupLeaderboard /> },
      { path: '/new', element: <Setup /> },
      { path: '/c/:compId/register', element: <Register /> },
      { path: '/c/:compId/:groupId/score', element: <ScoringConsole /> },
      { path: '/profile', element: <Placeholder title="Profile" /> },
      { path: '/admin', element: <Admin /> },
      { path: '*', element: <Placeholder title="Page not found" /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
);
