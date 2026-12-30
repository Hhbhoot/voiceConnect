import type { Message } from "./messages";

// Messages that the server has not confirmed yet. They are kept on the device,
// so that they survive a reload, and are sent in order once there is a
// connection. The server recognises a message by its clientId, so sending one
// again never creates a second one.

export interface OutboxMessage extends Message {
  clientId: string;
  // For a group, its name is the username
  recipient: { id: string; username: string; avatar: string };
  delivery: "sending" | "failed";
  order: number;
  upload?: Blob; // Photo or recording that still has to be uploaded
  // Stored too, so that all tabs count together
  attempts?: number;
  retryAt?: number;
}

export type NewOutboxMessage = Omit<OutboxMessage, "order" | "delivery">;

export interface OutboxStorage {
  getAll: () => Promise<OutboxMessage[]>;
  put: (message: OutboxMessage) => Promise<void>;
  // Only if it is still there: another tab may have deleted it
  update: (message: OutboxMessage) => Promise<void>;
  remove: (clientIds: string[]) => Promise<void>;
  clear: () => Promise<void>;
}

export interface OutboxTransport {
  isConnected: () => boolean;
  // Resolves to the changes for the message, such as the address of the photo
  upload: (
    message: OutboxMessage,
    signal: AbortSignal,
  ) => Promise<Partial<OutboxMessage>>;
  // Resolves to the message as saved by the server, or to nothing if the user
  // deleted it on another device since
  send: (message: OutboxMessage) => Promise<Message | null>;
}

// The server does not accept the message: trying again by itself is no use.
// The text is shown to the user.
export class RefusedError extends Error {}

// The server answered, but has a problem of its own. Without this error or the
// one above, there was no answer at all.
export class ServerError extends Error {}

const MAX_ATTEMPTS = 5; // With a connection. Being offline does not count.
const FIRST_DELAY = 2000; // Doubles with every attempt

const START_OVER = {
  delivery: "sending",
  error: undefined,
  attempts: undefined,
  retryAt: undefined,
} as const;

interface OutboxOptions {
  storage: OutboxStorage;
  transport: OutboxTransport;
  // Runs the task while no other tab does so
  lock?: (task: () => Promise<void>) => Promise<void>;
  // Tells the other tabs that something changed in the storage, or that a
  // message was sent
  announce?: (sent?: Message) => void;
}

export class Outbox {
  private items: OutboxMessage[] = []; // Of the signed-in user, in order
  private ownerId: string | null = null;
  private version = 0; // Increased by every change made in this tab
  private writes: Promise<unknown> = Promise.resolve();
  private unsaved = new Set<string>(); // Could not be stored, e.g. disk full
  // Sending to one person must not hold up the others
  private lanes = new Map<string, Promise<void>>();
  private uploads = new AbortController(); // Aborted when the user signs out
  private opening: Promise<void> = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private hasLock = false;
  private isRunning = false;
  private runAgain = false;
  private changeListeners = new Set<() => void>();
  private sentListeners = new Set<(message: Message) => void>();
  private failedListeners = new Set<(message: OutboxMessage) => void>();

  constructor(private options: OutboxOptions) {}

  getMessages = () => this.items;

  subscribe = (listener: () => void) =>
    this.listen(this.changeListeners, listener);
  onSent = (listener: (message: Message) => void) =>
    this.listen(this.sentListeners, listener);
  onFailed = (listener: (message: OutboxMessage) => void) =>
    this.listen(this.failedListeners, listener);

  // Loads what this user still had to send. Messages of someone else who used
  // this browser are deleted.
  async open(ownerId: string) {
    if (this.ownerId !== ownerId) {
      this.reset();
      this.ownerId = ownerId;
    }
    this.opening = this.load(ownerId);
    await this.opening;
    await this.flush();
  }

  private async load(ownerId: string) {
    const { storage } = this.options;
    try {
      const others = (await storage.getAll()).filter(
        (m) => m.senderId !== ownerId,
      );
      if (others.length > 0) {
        this.write(() => storage.remove(others.map((m) => m.clientId)));
      }
    } catch (error) {
      console.error("Outbox could not be read:", error);
    }
    await this.reload();
  }

  // Deletes everything, when the user signs out
  async clear() {
    this.reset();
    this.write(() => this.options.storage.clear());
    await this.writes;
  }

  private reset() {
    this.ownerId = null;
    this.unsaved.clear();
    this.uploads.abort();
    this.uploads = new AbortController();
    clearTimeout(this.timer);
    this.setItems([]);
  }

  // Also counts what is stored but was not loaded yet
  async countUnsent() {
    await this.reload();
    return this.items.length;
  }

  add(message: NewOutboxMessage) {
    const last = this.items[this.items.length - 1];
    const item: OutboxMessage = {
      ...message,
      delivery: "sending",
      order: Math.max(Date.now(), (last?.order ?? 0) + 1),
    };
    this.setItems([...this.items, item]);
    this.save(item, true);
    this.flush();
  }

  retry(clientId: string) {
    this.update(clientId, START_OVER);
    this.flush();
  }

  remove(clientId: string) {
    this.unsaved.delete(clientId);
    this.setItems(this.items.filter((m) => m.clientId !== clientId));
    this.write(() => this.options.storage.remove([clientId]));
  }

  // There is a new connection. Earlier attempts may have failed only because
  // the old one was dead, which can take a while to notice.
  async connected() {
    await this.opening;
    this.items
      .filter((m) => m.attempts)
      .forEach((m) => this.update(m.clientId, START_OVER));
    await this.flush();
  }

  // Another tab changed something. It may not be able to send it.
  async changedElsewhere(sent?: Message) {
    // Shown as sent before it leaves the outbox
    if (sent?.senderId === this.ownerId) this.notify(this.sentListeners, sent);
    await this.reload();
    await this.flush();
  }

  // Sends what is waiting. Safe to call at any time.
  async flush() {
    if (this.isRunning) {
      this.runAgain = true;
      if (this.hasLock) this.startLanes();
      return;
    }
    this.isRunning = true;
    try {
      do {
        this.runAgain = false;
        if (!this.canSend() || !this.items.some(isWaiting)) break;
        const { lock = (task) => task() } = this.options;
        await lock(() => this.sendWaiting());
      } while (this.runAgain);
    } catch (error) {
      console.error("Outbox error:", error);
    } finally {
      this.isRunning = false;
    }
  }

  private canSend = () =>
    this.ownerId !== null && this.options.transport.isConnected();

  private async sendWaiting() {
    // Another tab may have sent some while this one waited for the lock
    await this.reload();
    this.hasLock = true;
    this.startLanes();
    while (this.lanes.size > 0) await Promise.all(this.lanes.values());
    this.hasLock = false;
  }

  // Starts sending to everyone whose first message is due, and comes back for
  // those who have to wait after a problem
  private startLanes() {
    clearTimeout(this.timer);
    if (!this.canSend()) return;
    const firsts = new Map<string, OutboxMessage>();
    for (const message of this.items.filter(isWaiting)) {
      const { recipientId } = message;
      if (!firsts.has(recipientId)) firsts.set(recipientId, message);
    }
    let nextRetry = Infinity;
    for (const [recipientId, message] of firsts) {
      if (this.lanes.has(recipientId)) continue;
      if (isDue(message)) {
        const lane = this.sendTo(recipientId).finally(() => {
          this.lanes.delete(recipientId);
          this.startLanes();
        });
        this.lanes.set(recipientId, lane);
      } else {
        nextRetry = Math.min(nextRetry, message.retryAt!);
      }
    }
    if (nextRetry < Infinity) {
      this.timer = setTimeout(() => this.flush(), nextRetry - Date.now());
    }
  }

  // One after the other. After a problem, later messages to the same person
  // wait too, to keep them in order.
  private async sendTo(recipientId: string) {
    while (this.canSend()) {
      const next = this.items.find(
        (m) => isWaiting(m) && m.recipientId === recipientId,
      );
      if (!next || !isDue(next)) return;
      await this.sendOne(next);
    }
  }

  private async sendOne({ clientId }: OutboxMessage) {
    const { transport } = this.options;
    const { ownerId } = this;
    // Nothing if it was deleted or the user signed out in the meantime
    const find = () =>
      this.ownerId === ownerId
        ? this.items.find((m) => m.clientId === clientId)
        : undefined;
    try {
      let message = find();
      if (message?.upload) {
        const changes = await transport.upload(message, this.uploads.signal);
        if (!find()) return;
        // Do not upload again if only the next step fails
        this.update(clientId, { ...changes, upload: undefined });
        message = find();
      }
      if (!message) return;

      const saved = await transport.send(message);
      if (!find()) return;
      if (saved) {
        this.notify(this.sentListeners, saved);
        this.options.announce?.(saved);
      }
      this.remove(clientId);
    } catch (error) {
      const message = find();
      if (!message) return;
      if (error instanceof RefusedError) {
        this.fail(clientId, { error: error.message, attempts: undefined });
        return;
      }
      console.error("Error sending message:", error);
      if (!transport.isConnected()) return; // Sent after reconnecting

      const attempts = (message.attempts ?? 0) + 1;
      if (attempts < MAX_ATTEMPTS) {
        const delay = FIRST_DELAY * 2 ** (attempts - 1);
        this.update(clientId, { attempts, retryAt: Date.now() + delay });
      } else if (error instanceof ServerError) {
        const error = "The server has a problem. Try again later.";
        this.fail(clientId, { error, attempts: undefined });
      } else {
        // Tried again after the next connection, because of the attempts
        const error = "Check your connection and try again.";
        this.fail(clientId, { error, attempts });
      }
    }
  }

  private fail(clientId: string, changes: Partial<OutboxMessage>) {
    this.update(clientId, { ...changes, delivery: "failed" });
    const message = this.items.find((m) => m.clientId === clientId);
    if (message) this.notify(this.failedListeners, message);
  }

  private update(clientId: string, changes: Partial<OutboxMessage>) {
    const message = this.items.find((m) => m.clientId === clientId);
    if (!message) return;
    const updated = { ...message, ...changes };
    this.setItems(this.items.map((m) => (m === message ? updated : m)));
    this.save(updated, false);
  }

  private setItems(items: OutboxMessage[]) {
    this.items = items;
    this.version += 1;
    this.changeListeners.forEach((listener) => listener());
  }

  // If the device cannot store messages, they are still sent while the app
  // stays open
  private save(message: OutboxMessage, isNew: boolean) {
    const { storage } = this.options;
    const { clientId } = message;
    this.write(
      async () => {
        if (isNew || this.unsaved.has(clientId)) await storage.put(message);
        else await storage.update(message);
        this.unsaved.delete(clientId);
      },
      () => {
        const isShown = this.items.some((m) => m.clientId === clientId);
        if (isShown) this.unsaved.add(clientId);
      },
    );
  }

  // One change at a time, in order
  private write(change: () => Promise<void>, onError?: () => void) {
    this.writes = this.writes.then(async () => {
      try {
        await change();
        this.options.announce?.();
      } catch (error) {
        console.error("Outbox could not be saved:", error);
        onError?.();
      }
    });
  }

  // Takes over what is stored, unless this tab changes something meanwhile
  private async reload() {
    try {
      let stored: OutboxMessage[];
      let version: number;
      do {
        version = this.version;
        await this.writes;
        stored = await this.options.storage.getAll();
      } while (version !== this.version);
      const mine = stored.filter(
        (m) => m.senderId === this.ownerId && !this.unsaved.has(m.clientId),
      );
      const unsaved = this.items.filter((m) => this.unsaved.has(m.clientId));
      const failedElsewhere = mine.filter(
        (m) =>
          m.delivery === "failed" &&
          this.items.some((n) => n.clientId === m.clientId && isWaiting(n)),
      );
      this.setItems([...mine, ...unsaved].sort((a, b) => a.order - b.order));
      failedElsewhere.forEach((m) => this.notify(this.failedListeners, m));
    } catch (error) {
      console.error("Outbox could not be read:", error);
    }
  }

  private notify<T>(listeners: Set<(value: T) => void>, value: T) {
    listeners.forEach((listener) => {
      try {
        listener(value);
      } catch (error) {
        console.error("Outbox listener error:", error);
      }
    });
  }

  private listen<T>(listeners: Set<T>, listener: T) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
}

const isWaiting = (message: OutboxMessage) => message.delivery === "sending";
const isDue = ({ retryAt = 0 }: OutboxMessage) => retryAt <= Date.now();
