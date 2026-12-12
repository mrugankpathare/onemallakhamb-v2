import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { Layout } from './routes/Layout';
import { Lobby } from './routes/Lobby';
import { Competition } from './routes/Competition';
import { GroupLeaderboard } from './routes/GroupLeaderboard';
import { Placeholder } from './routes/Placeholder';

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Lobby /> },
      { path: '/c/:compId', element: <Competition /> },
      { path: '/c/:compId/:groupId', element: <GroupLeaderboard /> },
      { path: '/profile', element: <Placeholder title="Profile" /> },
      { path: '/admin', element: <Placeholder title="Admin" /> },
      { path: '*', element: <Placeholder title="Page not found" /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
