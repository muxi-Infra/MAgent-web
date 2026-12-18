export type MouseEventKind =
  | "wheel_up"
  | "wheel_down"
  | "left_press"
  | "other";

export interface ParsedMouseEvent {
  kind: MouseEventKind;
  /** 1-based terminal column */
  col: number;
  /** 1-based terminal row */
  row: number;
  button: number;
  release: boolean;
}

// eslint-disable-next-line no-control-regex
const SGR_MOUSE_REGEX = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])$/;
// eslint-disable-next-line no-control-regex
const LEGACY_X10_MOUSE_REGEX = /^\x1b\[M[\s\S]{3}$/;

export function parseMouseEvent(data: string): ParsedMouseEvent | null {
  const sgr = SGR_MOUSE_REGEX.exec(data);
  if (sgr) {
    const button = Number(sgr[1]);
    const col = Number(sgr[2]);
    const row = Number(sgr[3]);
    const release = sgr[4] === "m";

    // Wheel flags: bit 6 (64) set -> 64 = wheel up, 65 = wheel down (ignoring modifiers in bits 2..4)
    const wheelBit = (button & 64) !== 0;
    const baseBtn = button & 3;
    if (wheelBit && baseBtn === 0) {
      return { kind: "wheel_up", col, row, button, release };
    }
    if (wheelBit && baseBtn === 1) {
      return { kind: "wheel_down", col, row, button, release };
    }
    if (!wheelBit && baseBtn === 0 && !release && (button & 32) === 0) {
      return { kind: "left_press", col, row, button, release };
    }
    return { kind: "other", col, row, button, release };
  }

  if (LEGACY_X10_MOUSE_REGEX.test(data)) {
    const cb = data.charCodeAt(3) - 32;
    const col = data.charCodeAt(4) - 32;
    const row = data.charCodeAt(5) - 32;
    if ((cb & 64) !== 0 && (cb & 3) === 0) {
      return { kind: "wheel_up", col, row, button: cb, release: false };
    }
    if ((cb & 64) !== 0 && (cb & 3) === 1) {
      return { kind: "wheel_down", col, row, button: cb, release: false };
    }
    return { kind: "other", col, row, button: cb, release: false };
  }

  return null;
}
