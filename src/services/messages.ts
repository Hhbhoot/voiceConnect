import { API_CONFIG } from "@/config/env";
import type { Message } from "@/lib/messages";
import { authFetch } from "./auth";

// Throws errors with a text to show to the user
export const requestJson = async (path: string, options?: RequestInit) => {
  const response = await authFetch(
    `${API_CONFIG.BASE_URL}${path}`,
    options,
  ).catch(() => {
    throw new Error("Check your connection and try again.");
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.error ?? "Please try again.");
  }
  return data;
};

const withBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export interface MessageService {
  edit: (id: string, content: string) => Promise<Message>;
  // null takes the reaction back
  react: (id: string, emoji: string | null) => Promise<Message>;
  deleteForEveryone: (id: string) => Promise<Message>;
  deleteForMe: (id: string) => Promise<unknown>;
}

export const createMessageService = (
  path: string,
  fromServer: (message: any) => Message = (message) => message,
): MessageService => {
  const change = async (id: string, options: RequestInit) =>
    fromServer((await requestJson(`${path}/${id}`, options)).message);
  return {
    edit: (id, content) => change(id, withBody("PATCH", { content })),
    react: (id, emoji) =>
      change(
        `${id}/reaction`,
        emoji === null ? { method: "DELETE" } : withBody("PUT", { emoji }),
      ),
    deleteForEveryone: (id) => change(id, { method: "DELETE" }),
    deleteForMe: (id) =>
      requestJson(`${path}/${id}/for-me`, { method: "DELETE" }),
  };
};

export const messageService = createMessageService("/messages");
