import { useEffect, useRef } from "react";
import { useSocket } from "@/contexts/SocketContext";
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
    const handleRead = (data: { conversationId: string; userId: string }) => {
      if (data.userId !== authService.getCurrentUser()?.id) return;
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
    return conversations.map((c) =>
      readAtRef.current[c._id] >= startedAt ? { ...c, unreadCount: 0 } : c,
    );
  };
};
