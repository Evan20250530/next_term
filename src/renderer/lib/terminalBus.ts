type DataHandler = (data: string) => void;

const MAX_PENDING_CHARS = 256 * 1024;

class TerminalDataBus {
  private readonly handlers = new Map<string, DataHandler>();
  private readonly pending = new Map<string, string[]>();
  private readonly pendingLen = new Map<string, number>();

  push(tabId: string, data: string): void {
    const handler = this.handlers.get(tabId);
    if (handler) {
      handler(data);
      return;
    }
    const list = this.pending.get(tabId) ?? [];
    let total = (this.pendingLen.get(tabId) ?? 0) + data.length;
    list.push(data);
    while (total > MAX_PENDING_CHARS && list.length > 1) {
      const dropped = list.shift()!;
      total -= dropped.length;
    }
    this.pending.set(tabId, list);
    this.pendingLen.set(tabId, total);
  }

  subscribe(tabId: string, handler: DataHandler): () => void {
    this.handlers.set(tabId, handler);
    const buffered = this.pending.get(tabId);
    if (buffered && buffered.length > 0) {
      this.pending.delete(tabId);
      this.pendingLen.delete(tabId);
      for (const chunk of buffered) {
        handler(chunk);
      }
    }
    return () => {
      if (this.handlers.get(tabId) === handler) {
        this.handlers.delete(tabId);
      }
    };
  }

  clear(tabId: string): void {
    this.handlers.delete(tabId);
    this.pending.delete(tabId);
    this.pendingLen.delete(tabId);
  }
}

export const terminalBus = new TerminalDataBus();
