import { API_CONFIG } from "@/config/env";
import { authFetch, authService, type User } from "./auth";

export interface Conversation {
  _id: string; // The other person's id
  user: User;
  lastMessage: {
    content: string;
    createdAt: string;
    sender: string; // User id
    type: string;
  };
  unreadCount: number;
}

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

  async markAsRead(partnerId: string) {
    const user = authService.getCurrentUser();
    if (!user) return;

    await authFetch(
      `${API_CONFIG.BASE_URL}/chat/${user.id}/${partnerId}/read`,
      { method: "POST" },
    );
  }
}

export const chatService = new ChatService();
