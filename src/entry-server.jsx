import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import AppleTestPage from './pages/AppleTestPage';
import UnidosBravuraPage from './pages/UnidosBravuraPage';
import PreValidationBookPage from './pages/PreValidationBookPage';
import CadViewerPage from './pages/CadViewerPage';
import OrigoPage from './pages/OrigoPage';
import { AboutPage, ContactPage, PrivacyPage, TermsPage } from './components/PublicInfoPages';

const PUBLIC_PAGES = {
  '/': AppleTestPage,
  '/sobre': AboutPage,
  '/contato': ContactPage,
  '/privacidade': PrivacyPage,
  '/termos': TermsPage,
  '/unidos_pela_bravura': UnidosBravuraPage,
  '/pre_validation_book': PreValidationBookPage,
  '/visualizador3d': CadViewerPage,
  '/origo': OrigoPage,
  '/origo/anatomia/dentes-superiores-individuais': OrigoPage,
  '/origo/anatomia/dentes-inferiores-individuais': OrigoPage,
  '/origo/anatomia/arcada-superior-troquelizada': OrigoPage,
  '/origo/anatomia/arcada-inferior-troquelizada': OrigoPage,
  ...Object.fromEntries([
    'segmento-anterior-superior-troquelizado','segmento-anterior-inferior-troquelizado',
    'segmento-posterior-superior-direito-troquelizado','segmento-posterior-superior-esquerdo-troquelizado',
    'segmento-posterior-inferior-esquerdo-troquelizado','segmento-posterior-inferior-direito-troquelizado',
  ].map(slug => ['/origo/anatomia/' + slug, OrigoPage]))
};

export function renderPage(pathname) {
  const Component = PUBLIC_PAGES[pathname];
  if (!Component) throw new Error('Unknown static prerender route: ' + pathname);
  const markup = renderToString(
    <MemoryRouter initialEntries={[pathname]}>
      {pathname.startsWith('/origo') ? (
        <Routes>
          <Route path="/origo" element={<OrigoPage />} />
          <Route path="/origo/anatomia/:slug" element={<OrigoPage />} />
        </Routes>
      ) : <Component />}
    </MemoryRouter>
  );
  const helmet = Helmet.renderStatic();
  return {
    markup,
    head: [
      helmet.title.toString(),
      helmet.meta.toString(),
      helmet.link.toString(),
      helmet.script.toString()
    ].filter(Boolean).join('\n')
  };
}
