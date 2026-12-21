import { useEffect, useState } from 'react';
import { DashboardPage } from './pages/DashboardPage';
import { MobileCompanionPage } from './pages/MobileCompanionPage';
import {
  DEFAULT_LOCKED_ROOM,
  loadDeviceRolePref,
  loadPairedRoom,
  saveDeviceRolePref,
} from './services/storage';

function resolveRoute(): { mode: 'ipad' | 'mobile'; room: string } {
  const raw = window.location.hash.replace(/^#/, '');
  const [pathPart, queryPart] = raw.split('?');
  const params = new URLSearchParams(queryPart ?? '');

  if (pathPart === '/mobile' || pathPart === '/gps' || pathPart === '/party') {
    const room = (params.get('room') || loadPairedRoom() || DEFAULT_LOCKED_ROOM).toUpperCase();
    return { mode: 'mobile', room };
  }

  if (pathPart === '/ipad') {
    return { mode: 'ipad', room: DEFAULT_LOCKED_ROOM };
  }

  // When opened from iOS/Android Add to Home Screen (start_url = './'),
  // automatically open Mobile Companion if this phone previously paired as mobile!
  if (loadDeviceRolePref() === 'mobile') {
    return { mode: 'mobile', room: loadPairedRoom() };
  }

  return { mode: 'ipad', room: DEFAULT_LOCKED_ROOM };
}

export function App() {
  const [route, setRoute] = useState(resolveRoute);

  useEffect(() => {
    const onHashChange = () => setRoute(resolveRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  if (route.mode === 'mobile') {
    return (
      <MobileCompanionPage
        roomId={route.room}
        onSwitchToIpad={() => {
          saveDeviceRolePref('ipad');
          window.location.hash = '#/ipad';
        }}
      />
    );
  }
  return <DashboardPage />;
}

export default App;
