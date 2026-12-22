import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { MockDataConnection, MockPeer } = vi.hoisted(() => {
  type EventHandler = (...args: any[]) => void;

  class MockDataConnection {
    open = false;
    sent: any[] = [];
    private handlers = new Map<string, EventHandler[]>();

    constructor(public peer: string) {}

    on(ev: string, fn: EventHandler) {
      const list = this.handlers.get(ev) ?? [];
      list.push(fn);
      this.handlers.set(ev, list);
      return this;
    }

    emit(ev: string, ...args: any[]) {
      for (const fn of this.handlers.get(ev) ?? []) {
        fn(...args);
      }
    }

    send(msg: any) {
      this.sent.push(msg);
    }

    close() {
      this.open = false;
      this.emit('close');
    }
  }

  class MockPeer {
    static instances: MockPeer[] = [];
    id?: string;
    destroyed = false;
    disconnected = false;
    open = false;
    conns: MockDataConnection[] = [];
    private handlers = new Map<string, EventHandler[]>();

    constructor(idOrOpts?: any, _opts?: any) {
      this.id = typeof idOrOpts === 'string' ? idOrOpts : `client-${MockPeer.instances.length}`;
      MockPeer.instances.push(this);
    }

    on(ev: string, fn: EventHandler) {
      const list = this.handlers.get(ev) ?? [];
      list.push(fn);
      this.handlers.set(ev, list);
      return this;
    }

    emit(ev: string, ...args: any[]) {
      for (const fn of this.handlers.get(ev) ?? []) {
        fn(...args);
      }
    }

    connect(targetId: string) {
      const c = new MockDataConnection(targetId);
      this.conns.push(c);
      return c;
    }

    reconnect() {
      this.disconnected = false;
    }

    destroy() {
      this.destroyed = true;
      this.open = false;
    }
  }

  return { MockDataConnection, MockPeer };
});

vi.mock('peerjs', () => ({
  default: MockPeer,
}));

import { IpadPeerHub, PhonePeerClient, getHubPeerId, getHubPeerSlots } from './peerSync';

describe('peerSync multi-slot self-healing & verified handshake', () => {
  beforeEach(() => {
    MockPeer.instances = [];
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone)' });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rotates hub slots when primary slot remains unavailable-id and auto-recovers on network errors', () => {
    expect(getHubPeerSlots('CAR01')).toEqual([
      'cardash-newton1306-CAR01',
      'cardash-newton1306-CAR01-S1',
      'cardash-newton1306-CAR01-S2',
    ]);

    const statuses: string[] = [];
    const hub = new IpadPeerHub('CAR01', {
      onStatus: (s) => statuses.push(s),
      onDevicesChange: () => {},
      onMessage: () => {},
    });

    hub.start();
    const p0 = MockPeer.instances[0];
    expect(p0.id).toBe(getHubPeerId('CAR01', 0));

    // Slot 0 locked on signaling server -> first sends remote hub:yield & retries slot 0
    p0.emit('error', { type: 'unavailable-id' });
    vi.advanceTimersByTime(1100);
    const p0Retry = MockPeer.instances[MockPeer.instances.length - 1];
    expect(p0Retry.id).toBe(getHubPeerId('CAR01', 0));

    // Still locked -> rotates quickly to slot -S1
    p0Retry.emit('error', { type: 'unavailable-id' });
    vi.advanceTimersByTime(500);
    const p1 = MockPeer.instances[MockPeer.instances.length - 1];
    expect(p1.id).toBe(getHubPeerId('CAR01', 1));
    p1.emit('open', p1.id);
    expect(statuses[statuses.length - 1]).toBe('ready');

    // Network drop -> emits error and automatically retries initPeer instead of staying dead
    p1.emit('error', { type: 'network', message: 'Lost network' });
    expect(statuses[statuses.length - 1]).toBe('error');
    vi.advanceTimersByTime(2100);
    const recovered = MockPeer.instances[MockPeer.instances.length - 1];
    expect(recovered).not.toBe(p1);
    recovered.emit('open', recovered.id);
    expect(statuses[statuses.length - 1]).toBe('ready');

    hub.destroy();
  });

  it('yields stale hub immediately when receiving hub:yield from a newer hub', () => {
    const statuses: string[] = [];
    const hub = new IpadPeerHub('CAR01', {
      onStatus: (s) => statuses.push(s),
      onDevicesChange: () => {},
      onMessage: () => {},
    });
    hub.start();
    const p0 = MockPeer.instances[0];
    p0.emit('open', p0.id);

    const incoming = new MockDataConnection('newer-temp-peer');
    incoming.open = true;
    p0.emit('connection', incoming);
    incoming.emit('data', { type: 'hub:yield', ts: Date.now() + 5000 });

    expect(p0.destroyed).toBe(true);
  });

  it('does NOT mark phone connected on channel open alone and promotes first verified live slot', () => {
    const statuses: string[] = [];
    const client = new PhonePeerClient(
      'CAR01',
      'dev-1',
      () => ({ deviceName: 'iPhone 11', gpsSharing: true }),
      {
        onStatus: (s) => statuses.push(s),
        onSnapshot: () => {},
      }
    );

    client.connect();
    const p = MockPeer.instances[0];
    p.open = true;
    p.emit('open', p.id);

    expect(p.conns.map((c) => c.peer)).toEqual(getHubPeerSlots('CAR01'));
    const [c0, c1, c2] = p.conns;

    // Ghost / frozen tab opens channel on slot 0 but never responds
    c0.open = true;
    c0.emit('open');
    expect(statuses).not.toContain('connected');
    expect(client.send({ type: 'ping', ts: 1 })).toBe(false);

    // Slot 2 unavailable error does not abort slot 1
    p.emit('error', {
      type: 'peer-unavailable',
      message: `Could not connect to peer ${c2.peer}`,
    });

    // Active iPad Hub on slot 1 opens and sends pong -> phone promotes slot 1 and marks connected!
    c1.open = true;
    c1.emit('open');
    expect(statuses).not.toContain('connected');
    c1.emit('data', { type: 'pong', ts: Date.now() });

    expect(statuses[statuses.length - 1]).toBe('connected');
    expect(c0.open).toBe(false); // closed stale ghost slot 0
    expect(client.send({ type: 'nav:cancel', deviceName: 'iPhone 11' })).toBe(true);

    client.destroy();
  });
});
