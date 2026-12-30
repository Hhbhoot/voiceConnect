import { API_CONFIG } from "@/config/env";
import { fromGroup, type Message } from "@/lib/messages";
import {
  Outbox,
  RefusedError,
  ServerError,
  type OutboxMessage,
  type OutboxStorage,
} from "@/lib/outbox";
import { authFetch } from "./auth";
import { socketService } from "./socket";

const NAME = "voiceconnect-outbox";
const STORE = "messages";
const STORAGE_TIMEOUT = 3000;
const STORAGE_PAUSE = 60000;
// How long to wait for the server
const SEND_TIMEOUT = 10000;
const UPLOAD_TIMEOUT = 120000;

const toPromise = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let database: Promise<IDBDatabase> | undefined;

const openDatabase = () => {
  database ??= (() => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE, { keyPath: "clientId" });
    return toPromise(request).then((db) => {
      db.onclose = () => (database = undefined);
      return db;
    });
  })();
  database.catch(() => (database = undefined));
  return database;
};

// Browsers sometimes never answer. Sending must not wait for that, and not
// again for every message.
let unavailableUntil = 0;

const withTimeout = <T>(start: () => Promise<T>) => {
  const error = new Error("The storage does not answer");
  if (Date.now() < unavailableUntil) return Promise.reject<T>(error);
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      unavailableUntil = Date.now() + STORAGE_PAUSE;
      reject(error);
    }, STORAGE_TIMEOUT);
    start()
      .then(resolve, reject)
      .finally(() => clearTimeout(timeout));
  });
};

const change = (run: (store: IDBObjectStore) => void) =>
  withTimeout(() =>
    openDatabase().then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const transaction = db.transaction(STORE, "readwrite");
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
          run(transaction.objectStore(STORE));
        }),
    ),
  );

const storage: OutboxStorage = {
  getAll: () =>
    withTimeout(() =>
      openDatabase().then((db) =>
        toPromise<OutboxMessage[]>(
          db.transaction(STORE).objectStore(STORE).getAll(),
        ),
      ),
    ),
  put: (message) => change((store) => store.put(message)),
  update: (message) =>
    change((store) => {
      const existing = store.getKey(message.clientId);
      existing.onsuccess = () => {
        if (existing.result !== undefined) store.put(message);
      };
    }),
  remove: (clientIds) =>
    change((store) => clientIds.forEach((id) => store.delete(id))),
  clear: () => change((store) => store.clear()),
};

const upload = async (
  { type, upload: file }: OutboxMessage,
  signedOut: AbortSignal,
) => {
  const isImage = type === "image";
  const form = new FormData();
  form.append(
    isImage ? "image" : "audio",
    file!,
    file instanceof File ? file.name : "voice-message.webm",
  );
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, UPLOAD_TIMEOUT);
  signedOut.addEventListener("abort", abort);
  const response = await authFetch(
    `${API_CONFIG.BASE_URL}/upload/${isImage ? "image" : "audio"}`,
    {
      method: "POST",
      body: form,
      signal: controller.signal,
    },
  ).finally(() => {
    clearTimeout(timeout);
    signedOut.removeEventListener("abort", abort);
  });
  if (response.status === 400 || response.status === 413) {
    throw new RefusedError(
      isImage
        ? "The photo could not be uploaded."
        : "The recording could not be uploaded.",
    );
  }
  const result = response.ok ? await response.json() : {};
  const url = isImage ? result.imageUrl : result.audioUrl;
  if (!url) throw new ServerError(`Upload status ${response.status}`);
  return isImage
    ? { imageUrl: url, publicId: result.publicId }
    : { audioUrl: url };
};

const send = async (message: OutboxMessage): Promise<Message | null> => {
  const socket = socketService.getSocket();
  if (!socket?.connected) throw new Error("No connection");
  const { groupId } = message;
  const reply = await socket
    .timeout(SEND_TIMEOUT)
    .emitWithAck(groupId ? "send-group-message" : "send-message", {
      ...(groupId ? { groupId } : { recipientId: message.recipientId }),
      message: {
        clientId: message.clientId,
        senderId: message.senderId,
        content: message.content,
        type: message.type,
        imageUrl: message.imageUrl,
        publicId: message.publicId,
        caption: message.caption,
        audioUrl: message.audioUrl,
        duration: message.duration,
        gifUrl: message.gifUrl,
        width: message.width,
        height: message.height,
        replyTo: message.replyTo?.id,
      },
    });
  if (reply.ok) {
    // Null if it was deleted on another device meanwhile
    return groupId && reply.message ? fromGroup(reply.message) : reply.message;
  }
  throw reply.retry
    ? new ServerError(reply.error)
    : new RefusedError(reply.error);
};

const channel =
  "BroadcastChannel" in window ? new BroadcastChannel(NAME) : undefined;

export const outbox = new Outbox({
  storage,
  transport: {
    isConnected: () => !!socketService.getSocket()?.connected,
    upload,
    send,
  },
  lock: navigator.locks
    ? async (task) => {
        await navigator.locks.request(NAME, task);
      }
    : undefined,
  announce: (sent) => channel?.postMessage(sent),
});

channel?.addEventListener("message", ({ data }) =>
  outbox.changedElsewhere(data),
);
