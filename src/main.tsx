import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { DesktopAuthBridge } from './components/DesktopAuthBridge.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const isDesktopAuthBridge =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('desktopAuthBridge') === '1';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>{isDesktopAuthBridge ? <DesktopAuthBridge /> : <App />}</ErrorBoundary>,
);
