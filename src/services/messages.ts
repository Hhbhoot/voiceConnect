import { API_CONFIG } from "@/config/env";
import type { Message } from "@/lib/messages";
import { authFetch } from "./auth";

const request = async (path: string, options: RequestInit) => {
  const response = await authFetch(
    `${API_CONFIG.BASE_URL}/messages/${path}`,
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

export const messageService = {
  edit: async (id: string, content: string): Promise<Message> => {
    const { message } = await request(id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    return message;
  },
  // null takes the reaction back
  react: async (id: string, emoji: string | null): Promise<Message> => {
    const { message } = await request(
      `${id}/reaction`,
      emoji === null
        ? { method: "DELETE" }
        : {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ emoji }),
          },
    );
    return message;
  },
  deleteForEveryone: async (id: string): Promise<Message> =>
    (await request(id, { method: "DELETE" })).message,
  deleteForMe: (id: string): Promise<unknown> =>
    request(`${id}/for-me`, { method: "DELETE" }),
};
