import { useEffect, useState } from 'react';
import { DashboardPage } from './pages/DashboardPage';
import { MusicGuestPage } from './pages/MusicGuestPage';
import { PhoneGpsPage } from './pages/PhoneGpsPage';

function parseHashRoute(): { path: string; room: string } {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart] = raw.split('?');
  const params = new URLSearchParams(queryPart ?? '');
  const room = (params.get('room') ?? 'CAR01').toUpperCase();
  return { path: pathPart || '/', room };
}

export function App() {
  const [route, setRoute] = useState(parseHashRoute);

  useEffect(() => {
    const onHashChange = () => setRoute(parseHashRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  if (route.path === '/gps') {
    return <PhoneGpsPage roomId={route.room} />;
  }
  if (route.path === '/party') {
    return <MusicGuestPage roomId={route.room} />;
  }
  return <DashboardPage />;
}

export default App;
