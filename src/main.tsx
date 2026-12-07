import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { LanguageProvider } from './i18n/LanguageContext';
import { StudioMotionProvider } from './motion/MotionSystemContext';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <LanguageProvider>
    <StudioMotionProvider>
      <App />
    </StudioMotionProvider>
  </LanguageProvider>
);
