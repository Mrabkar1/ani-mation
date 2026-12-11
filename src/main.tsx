import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { LanguageProvider } from './i18n/LanguageContext';
import { StudioMotionProvider } from './motion/MotionSystemContext';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <LanguageProvider>
      <StudioMotionProvider>
        <App />
      </StudioMotionProvider>
    </LanguageProvider>
  </ErrorBoundary>
);
