import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './theme/tokens.css';
import './theme/tokens.v2.css';
import './theme/global.css';
import { App } from './app/App';
import { ThemePreviewV2 } from './theme';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root not found');
}

const isV2Preview = new URLSearchParams(window.location.search).get('preview') === 'v2';

createRoot(rootElement).render(
  <StrictMode>
    {isV2Preview ? <ThemePreviewV2 /> : <App />}
  </StrictMode>,
);
