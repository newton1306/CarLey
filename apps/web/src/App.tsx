import { useEffect } from 'react';
import { DashboardPage } from './pages/DashboardPage';

export function App() {
  useEffect(() => {
    // Redirect legacy #/mobile links cleanly to the dedicated mobile.html app
    const hash = window.location.hash.replace(/^#/, '');
    if (hash.startsWith('/mobile') || hash.startsWith('/gps') || hash.startsWith('/party')) {
      const [, qs] = hash.split('?');
      window.location.replace(`./mobile.html${qs ? `?${qs}` : ''}`);
    }
  }, []);

  return <DashboardPage />;
}

export default App;
