import { useEffect } from 'react';
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom';
import { BottomNav, NotFound } from './components/Layout';
import { UpdateBar } from './components/UpdateBar';
import Home from './screens/Home';
import List from './screens/List';
import Editor from './screens/Editor';
import Detail from './screens/Detail';
import SignHere from './screens/SignHere';
import Send from './screens/Send';
import QuickPdf from './screens/QuickPdf';
import RemoteSign from './screens/RemoteSign';
import Receive from './screens/Receive';
import Settings from './screens/Settings';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <HashRouter>
      <ScrollToTop />
      <div className="app">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/presupuestos" element={<List />} />
          <Route path="/nuevo" element={<Editor />} />
          <Route path="/enviar-pdf" element={<QuickPdf />} />
          <Route path="/p/:id" element={<Detail />} />
          <Route path="/p/:id/editar" element={<Editor />} />
          <Route path="/p/:id/firmar" element={<SignHere />} />
          <Route path="/p/:id/enviar" element={<Send />} />
          <Route path="/firmar" element={<RemoteSign />} />
          <Route path="/recibir" element={<Receive />} />
          <Route path="/ajustes" element={<Settings />} />
          <Route path="*" element={<NotFound what="Esta página" back="/" />} />
        </Routes>
        <BottomNav />
      </div>
      <UpdateBar />
    </HashRouter>
  );
}
