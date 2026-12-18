/**
 * Coalesces high-frequency store updates (e.g. 60+ SSE deltas/sec)
 * into a steady ~30fps render cadence while allowing immediate flushes
 * for user interactions or terminal events.
 */
export class FrameScheduler {
  private readonly intervalMs: number;
  private readonly onFlush: (force: boolean) => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastFlushAt = 0;
  private pendingForce = false;
  private disposed = false;

  constructor(onFlush: (force: boolean) => void, intervalMs = 33) {
    this.onFlush = onFlush;
    this.intervalMs = intervalMs;
  }

  schedule(force = false): void {
    if (this.disposed) return;
    if (force) {
      this.pendingForce = true;
    }

    const now = Date.now();
    const elapsed = now - this.lastFlushAt;
    if (elapsed >= this.intervalMs && this.timer === null) {
      this.flushNow();
      return;
    }

    if (this.timer === null) {
      const delay = Math.max(0, this.intervalMs - elapsed);
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flushNow();
      }, delay);
    }
  }

  flushImmediate(force = false): void {
    if (this.disposed) return;
    if (force) {
      this.pendingForce = true;
    }
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.flushNow();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private flushNow(): void {
    if (this.disposed) return;
    const force = this.pendingForce;
    this.pendingForce = false;
    this.lastFlushAt = Date.now();
    this.onFlush(force);
  }
}
