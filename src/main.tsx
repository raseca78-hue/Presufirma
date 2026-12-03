import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { requestPersistentStorage } from './lib/browser';
import { deleteRemote } from './lib/cloud';
import { db } from './db/db';
import { cleanOrphanArchivos, remoteHooks } from './db/repo';

requestPersistentStorage();
remoteHooks.discard = (r, clave) => void deleteRemote(r, clave);
cleanOrphanArchivos(db).catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
