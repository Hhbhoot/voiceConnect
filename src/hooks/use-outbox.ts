import { useMemo, useSyncExternalStore } from "react";
import type { OutboxMessage } from "@/lib/outbox";
import { outbox } from "@/services/outbox";

// Addresses of photos and recordings that are only on this device
const localUrls = new Map<string, string>();

const withLocalUrl = (message: OutboxMessage): OutboxMessage => {
  const { clientId, type, upload } = message;
  if (upload && !localUrls.has(clientId)) {
    localUrls.set(clientId, URL.createObjectURL(upload));
  }
  // Kept while uploading and sending, so that it does not load again
  const url = localUrls.get(clientId);
  if (!url) return message;
  return type === "image"
    ? { ...message, imageUrl: url }
    : { ...message, audioUrl: url };
};

const releaseUrls = (messages: OutboxMessage[]) => {
  for (const [clientId, url] of localUrls) {
    if (messages.some((m) => m.clientId === clientId)) continue;
    localUrls.delete(clientId);
    // It may still be shown or played for a moment
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
};
outbox.subscribe(() => releaseUrls(outbox.getMessages()));

// Messages the server has not confirmed yet, to everyone, oldest first
export const useOutbox = (): OutboxMessage[] => {
  const messages = useSyncExternalStore(outbox.subscribe, outbox.getMessages);
  return useMemo(() => messages.map(withLocalUrl), [messages]);
};
