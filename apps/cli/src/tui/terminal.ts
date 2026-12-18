import { ProcessTerminal, type Terminal } from "@mariozechner/pi-tui";

const ENTER_ALT_SCREEN = "\x1b[?1049h\x1b[2J\x1b[H";
const EXIT_ALT_SCREEN = "\x1b[?1049l";
const ENABLE_SGR_MOUSE = "\x1b[?1000h\x1b[?1006h";
const DISABLE_SGR_MOUSE = "\x1b[?1006l\x1b[?1000l";

/**
 * Wraps a pi-tui Terminal with Alternate Screen Buffer + SGR mouse wheel/click
 * reporting and idempotent restoration so exiting or crashing never corrupts
 * the host shell.
 */
export class AlternateScreenTerminal implements Terminal {
  private readonly inner: Terminal;
  private altScreenActive = false;
  private mouseActive = false;
  private started = false;

  constructor(inner?: Terminal) {
    this.inner = inner ?? new ProcessTerminal();
  }

  get columns(): number {
    return this.inner.columns;
  }

  get rows(): number {
    return this.inner.rows;
  }

  get kittyProtocolActive(): boolean {
    return this.inner.kittyProtocolActive;
  }

  start(onInput: (data: string) => void, onResize: () => void): void {
    if (this.started) return;
    this.started = true;
    this.inner.start(onInput, onResize);
    if (!this.altScreenActive) {
      this.inner.write(ENTER_ALT_SCREEN);
      this.altScreenActive = true;
    }
    if (!this.mouseActive) {
      this.inner.write(ENABLE_SGR_MOUSE);
      this.mouseActive = true;
    }
  }

  stop(): void {
    if (!this.started && !this.altScreenActive && !this.mouseActive) return;
    if (this.mouseActive) {
      this.inner.write(DISABLE_SGR_MOUSE);
      this.mouseActive = false;
    }
    if (this.altScreenActive) {
      this.inner.write(EXIT_ALT_SCREEN);
      this.altScreenActive = false;
    }
    if (this.started) {
      this.started = false;
      this.inner.stop();
    }
  }

  async drainInput(maxMs?: number, idleMs?: number): Promise<void> {
    await this.inner.drainInput(maxMs, idleMs);
  }

  write(data: string): void {
    this.inner.write(data);
  }

  moveBy(lines: number): void {
    this.inner.moveBy(lines);
  }

  hideCursor(): void {
    this.inner.hideCursor();
  }

  showCursor(): void {
    this.inner.showCursor();
  }

  clearLine(): void {
    this.inner.clearLine();
  }

  clearFromCursor(): void {
    this.inner.clearFromCursor();
  }

  clearScreen(): void {
    this.inner.clearScreen();
  }

  setTitle(title: string): void {
    this.inner.setTitle(title);
  }

  setProgress(active: boolean): void {
    this.inner.setProgress(active);
  }
}
