import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { appStore } from './app/state';
import { startSfx } from './lib/sfx';
import { lockZoom } from './lib/zoom';

lockZoom();
startSfx();
void appStore.init();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
