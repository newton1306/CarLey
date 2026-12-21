import { useEffect } from 'react';
import { DashboardPage } from './pages/DashboardPage';
import { useSwUpdate } from './services/pwaUpdate';

export function App() {
  const { swUpdateReady, applySwUpdate } = useSwUpdate();

  useEffect(() => {
    // Redirect legacy #/mobile links cleanly to the dedicated mobile.html app
    const hash = window.location.hash.replace(/^#/, '');
    if (hash.startsWith('/mobile') || hash.startsWith('/gps') || hash.startsWith('/party')) {
      const [, qs] = hash.split('?');
      window.location.replace(`./mobile.html${qs ? `?${qs}` : ''}`);
    }
  }, []);

  return <DashboardPage swUpdateReady={swUpdateReady} onApplySwUpdate={applySwUpdate} />;
}

export default App;
