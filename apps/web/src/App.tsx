import { useEffect, useState } from 'react';
import { DashboardPage } from './pages/DashboardPage';
import { MobileCompanionPage } from './pages/MobileCompanionPage';
import {
  DEFAULT_LOCKED_ROOM,
  loadDeviceRolePref,
  loadPairedRoom,
  saveDeviceRolePref,
} from './services/storage';

function isPhoneViewport(): boolean {
  // iPad Air 4 short side is 820px; phones have short screen side < 600px
  const shortSide = Math.min(window.screen.width, window.screen.height);
  const isPhoneUa = /iPhone|Android.*Mobile/i.test(navigator.userAgent);
  return shortSide < 600 || isPhoneUa;
}

function resolveRoute(): { mode: 'ipad' | 'mobile'; room: string } {
  if (window.location.pathname.endsWith('mobile.html')) {
    const qs = new URLSearchParams(window.location.search);
    const room = (qs.get('room') || loadPairedRoom() || DEFAULT_LOCKED_ROOM).toUpperCase();
    return { mode: 'mobile', room };
  }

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

  const rolePref = loadDeviceRolePref();
  if (rolePref === 'mobile') {
    return { mode: 'mobile', room: loadPairedRoom() };
  }

  // Fallback for iOS standalone PWA where localStorage is isolated from Safari:
  // If launched on a phone screen without explicit #/ipad, open Mobile Companion automatically!
  if (!rolePref && isPhoneViewport()) {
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
