import { API_CONFIG } from "@/config/env";
import type { Message, MessageStatus } from "@/lib/messages";
import { authFetch, authService, type User } from "./auth";

export interface Conversation {
  _id: string; // The other person's id
  user: User;
  lastMessage: {
    _id: string;
    status?: MessageStatus;
    delivery?: Message["delivery"]; // Only while it is not sent yet
    content: string;
    createdAt: string;
    sender: string; // User id
    type: string;
    isDeleted?: boolean;
  };
  unreadCount: number;
}

// Passed along when opening a chat. The browser keeps it in its history, also for
// the next person who signs in: they must not see it.
export const chatState = (chatUser: User) => ({
  chatUser,
  viewerId: authService.getCurrentUser()?.id,
});

class ChatService {
  async getConversations(): Promise<Conversation[]> {
    const user = authService.getCurrentUser();
    if (!user) throw new Error("No user logged in");

    const response = await authFetch(
      `${API_CONFIG.BASE_URL}/conversations/${user.id}`,
    );

    if (!response.ok) {
      throw new Error("Failed to fetch conversations");
    }

    return response.json();
  }
}

export const chatService = new ChatService();
