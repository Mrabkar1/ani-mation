import {createRoot} from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { LanguageProvider } from './i18n/LanguageContext';
import { SystemStatusProvider } from './context/SystemStatusContext';
import { StudioMotionProvider } from './motion/MotionSystemContext';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <LanguageProvider>
      <SystemStatusProvider>
        <StudioMotionProvider>
          <App />
        </StudioMotionProvider>
      </SystemStatusProvider>
    </LanguageProvider>
  </ErrorBoundary>
);
