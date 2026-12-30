// The referee lives in the game. Native code only advertises the page and moves packets.
type Receive = (message: string) => void;

export interface RoomHost {
  addresses(): Promise<string[]>;
  create(index: number, receive: Receive): Promise<string>;
  send(packet: string): void;
  stop(): void;
}

interface AndroidRoom {
  addresses(): string;
  create(index: number): string;
  poll(): string | null;
  send(packet: string): void;
  stop(): void;
}

declare global {
  interface Window {
    StarRoom?: AndroidRoom;
    StarDesktop?: RoomHost;
    starRoomPending?: () => void;
    leaveStarRoom?: () => boolean;
  }
}

// Android's WebView bridge is synchronous. Drain a bounded batch on notifications,
// with a low-rate fallback for WebViews that drop a notification while resuming.
function androidHost(native: AndroidRoom): RoomHost {
  let timer: number | undefined;
  let receiver: Receive | undefined;

  function drain() {
    for (let i = 0; i < 24 && receiver; i++) {
      const packet = native.poll();
      if (!packet) break;
      receiver(packet);
    }
  }
  window.starRoomPending = drain;
  return {
    async addresses() {
      return native.addresses().split(",").filter(Boolean);
    },
    async create(index, receive) {
      const url = native.create(index);
      if (url) {
        receiver = receive;
        timer = window.setInterval(drain, 100);
      }
      return url;
    },
    send: packet => native.send(packet),
    stop() {
      receiver = undefined;
      clearInterval(timer);
      native.stop();
    },
  };
}

export function roomHost(): RoomHost | undefined {
  if (window.StarRoom) return androidHost(window.StarRoom);
  return window.StarDesktop;
}

// Keep the Android Back button contract, without exposing any transport to controls.
let exitRoom: () => boolean;
export function bindRoomExit(exit: () => boolean) {
  exitRoom = exit;
  window.leaveStarRoom = exit;
}
export function requestRoomExit() {
  return exitRoom?.();
}
