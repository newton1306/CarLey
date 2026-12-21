import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MobileCompanionPage } from './pages/MobileCompanionPage';
import { useSwUpdate } from './services/pwaUpdate';
import { DEFAULT_LOCKED_ROOM, loadPairedRoom } from './services/storage';
import './index.css';

function getRoomFromLocation(): string {
  const searchParams = new URLSearchParams(window.location.search);
  const queryRoom = searchParams.get('room');
  if (queryRoom) return queryRoom.toUpperCase();

  const hash = window.location.hash.replace(/^#/, '');
  const [, hashQuery] = hash.split('?');
  const hashParams = new URLSearchParams(hashQuery ?? '');
  const hashRoom = hashParams.get('room');
  if (hashRoom) return hashRoom.toUpperCase();

  return loadPairedRoom() || DEFAULT_LOCKED_ROOM;
}

const roomId = getRoomFromLocation();

function MobileRoot() {
  const { swUpdateReady, applySwUpdate } = useSwUpdate();
  return (
    <MobileCompanionPage
      roomId={roomId}
      swUpdateReady={swUpdateReady}
      onApplySwUpdate={applySwUpdate}
    />
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MobileRoot />
  </StrictMode>
);
