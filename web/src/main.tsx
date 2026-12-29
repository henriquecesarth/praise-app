import './utils/preload_error'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import App from './App.tsx'
import './index.css'
import { ChunkLoadBoundary, RouteError } from './components/ChunkLoadBoundary'
import { UpdateNotice } from './components/UpdateNotice'
import { installUpdateGuard } from './utils/update_guard'

installUpdateGuard()

void import('./pwa').then(({ initializePWA }) => initializePWA())

const router = createBrowserRouter([{ path: '*', element: <App />, ErrorBoundary: RouteError }]);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ChunkLoadBoundary>
      <RouterProvider router={router} />
      <UpdateNotice />
    </ChunkLoadBoundary>
  </React.StrictMode>,
)
