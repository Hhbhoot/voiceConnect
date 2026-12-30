import { useEffect, useRef } from "react";
import { useSocket } from "@/contexts/SocketContext";
import type { ReceiptEvent } from "@/lib/messages";
import { withReceipts } from "@/lib/receipts";
import { authService } from "@/services/auth";
import { chatService, type Conversation } from "@/services/chat";

// Loads the conversations. Ones that are read while the answer is on its way
// have no unread messages, whatever the answer says: this happens when someone
// is unblocked in their open chat.
export const useLoadConversations = () => {
  const { socket } = useSocket();
  const readAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!socket) return;
    const handleRead = (data: ReceiptEvent) => {
      if (data.userId !== authService.getCurrentUser()?.id) return;
      if (data.hasNewer) {
        delete readAtRef.current[data.conversationId];
        return;
      }
      readAtRef.current[data.conversationId] = performance.now();
    };
    socket.on("messages-read", handleRead);
    return () => {
      socket.off("messages-read", handleRead);
    };
  }, [socket]);

  return async (): Promise<Conversation[]> => {
    const startedAt = performance.now();
    const conversations = await chatService.getConversations();
    return conversations.map((c) => ({
      ...c,
      lastMessage: withReceipts(c.lastMessage, c.lastMessage._id),
      unreadCount: readAtRef.current[c._id] >= startedAt ? 0 : c.unreadCount,
    }));
  };
};
