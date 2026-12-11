import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Inter, self-hosted (latin subset includes å, ä, ö) so the app works offline.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './styles.css';
import App from './App';
import { loadThemePref, resolveDark } from './lib/theme';
import { keepUpdated } from './lib/updates';

// Set the theme class before the first paint to avoid a light/dark flash.
{
  const dark = resolveDark(loadThemePref(), window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
  document.documentElement.classList.add(dark ? 'ht-dark' : 'ht-light');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

keepUpdated();
