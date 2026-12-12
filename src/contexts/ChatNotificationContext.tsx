import React, { createContext, useContext, useEffect, useState } from "react";
import { useSocket } from "./SocketContext";
import { authService, type User } from "@/services/auth";
import { notificationService } from "@/services/notifications";
import { useToast } from "@/components/ui/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useLocation, useNavigate } from "react-router-dom";
import { chatService } from "@/services/chat";

interface ChatNotificationContextType {
  unreadCount: number;
  unreadMessages: Map<string, number>;
  markAsRead: (userId: string) => void;
  clearAllUnread: () => void;
}

const ChatNotificationContext = createContext<
  ChatNotificationContextType | undefined
>(undefined);

export const useChatNotifications = () => {
  const context = useContext(ChatNotificationContext);
  if (context === undefined) {
    throw new Error(
      "useChatNotifications must be used within a ChatNotificationProvider",
    );
  }
  return context;
};

interface ChatNotificationProviderProps {
  children: React.ReactNode;
}

export const ChatNotificationProvider: React.FC<
  ChatNotificationProviderProps
> = ({ children }) => {
  const { socket } = useSocket();
  const { toast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [unreadMessages, setUnreadMessages] = useState<Map<string, number>>(
    new Map(),
  );
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [currentChatUser, setCurrentChatUser] = useState<string | null>(null);

  // Track current chat user based on location
  useEffect(() => {
    const user = authService.getCurrentUser();
    setCurrentUser(user);

    // Extract current chat user from location state
    if (location.pathname === "/chat" && location.state) {
      const { chatUser } = location.state as { chatUser?: User };
      setCurrentChatUser(chatUser?.id || null);
    } else {
      setCurrentChatUser(null);
    }
  }, [location]);

  // A notification was tapped while the app was open (see public/sw.js)
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    const handleOpen = (event: MessageEvent) => {
      if (event.data?.type !== "open") return;
      // Leaving the call page would hang up
      if (window.location.pathname !== "/call") navigate(event.data.url);
    };
    navigator.serviceWorker.addEventListener("message", handleOpen);
    return () =>
      navigator.serviceWorker.removeEventListener("message", handleOpen);
  }, [navigate]);

  useEffect(() => {
    if (socket && currentUser) {
      const handleNewMessage = (messageData: {
        id: string;
        senderId: string;
        senderName: string;
        content: string;
        timestamp: string;
        type: string;
      }) => {
        // Don't count messages from current user
        if (messageData.senderId === currentUser.id) {
          return;
        }

        const isCurrentChat = currentChatUser === messageData.senderId;
        const isAppVisible = document.visibilityState === "visible";
        const isOnChatPage = location.pathname === "/chat";

        // Always update unread count first
        setUnreadMessages((prev) => {
          const newMap = new Map(prev);
          const currentCount = newMap.get(messageData.senderId) || 0;
          newMap.set(messageData.senderId, currentCount + 1);
          return newMap;
        });

        // Show notification if user is not actively chatting with sender
        if (!isCurrentChat || !isAppVisible || !isOnChatPage) {
          // Show browser notification
          notificationService.showChatMessageNotification(
            messageData.senderName,
            messageData.content,
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${messageData.senderName}`,
            messageData.senderId,
            currentUser?.id,
          );

          // Show toast notification if app is visible but not in the specific chat
          if (isAppVisible && (!isOnChatPage || !isCurrentChat)) {
            toast({
              title: `💬 ${messageData.senderName}`,
              description:
                messageData.type === "image"
                  ? "📸 Sent an image"
                  : messageData.type === "voice"
                    ? "🎵 Sent a voice message"
                    : messageData.content.length > 50
                      ? messageData.content.substring(0, 50) + "..."
                      : messageData.content,
              duration: 5000,
              action: (
                <ToastAction
                  altText="Mark as Read"
                  onClick={async () => {
                    if (currentUser) {
                      // Call backend to mark as read
                      await chatService.markAsRead(messageData.senderId);
                      // Update local state
                      markAsRead(messageData.senderId);
                      // Emit socket event for real-time update if connected
                      if (socket) {
                        socket.emit("mark-messages-read", {
                          senderId: messageData.senderId,
                          recipientId: currentUser.id,
                        });
                      }
                    }
                  }}
                >
                  Mark as Read
                </ToastAction>
              ),
            });
          }
        }
      };

      // Listen for new messages
      socket.on("message", handleNewMessage);

      // Listen for typing indicators (optional: could show subtle notifications)
      const handleTyping = (data: { userId: string; userName: string }) => {
        // Only show typing notification if not in current chat
        if (data.userId !== currentChatUser && location.pathname !== "/chat") {
          toast({
            title: `💭 ${data.userName} is typing...`,
            description: "New message incoming",
            duration: 2000,
          });
        }
      };
      socket.on("typing", handleTyping);

      return () => {
        socket.off("message", handleNewMessage);
        socket.off("typing", handleTyping);
      };
    }
  }, [socket, currentUser, currentChatUser, location, toast]);

  // Listen for navigation to chat to clear notifications
  useEffect(() => {
    const handleNavigateToChat = (event: CustomEvent) => {
      const { userId } = event.detail;
      markAsRead(userId);
    };

    window.addEventListener(
      "navigateToChat",
      handleNavigateToChat as EventListener,
    );

    return () => {
      window.removeEventListener(
        "navigateToChat",
        handleNavigateToChat as EventListener,
      );
    };
  }, []);

  // Clear notifications when entering a chat
  useEffect(() => {
    if (currentChatUser) {
      markAsRead(currentChatUser);
      notificationService.clearChatNotifications();
    }
  }, [currentChatUser]);

  // Also clear unread count when user is actively viewing chat page
  useEffect(() => {
    if (location.pathname === "/chat" && currentChatUser) {
      // Mark messages as read on the server
      if (socket) {
        socket.emit("mark-messages-read", {
          senderId: currentChatUser,
          recipientId: currentUser?.id,
        });
      }
      markAsRead(currentChatUser);
    }
  }, [location.pathname, currentChatUser, socket, currentUser]);

  const markAsRead = (userId: string) => {
    setUnreadMessages((prev) => {
      const newMap = new Map(prev);
      newMap.delete(userId);
      return newMap;
    });
  };

  const clearAllUnread = () => {
    setUnreadMessages(new Map());
    notificationService.clearChatNotifications();
  };

  const unreadCount = Array.from(unreadMessages.values()).reduce(
    (sum, count) => sum + count,
    0,
  );

  const value: ChatNotificationContextType = {
    unreadCount,
    unreadMessages,
    markAsRead,
    clearAllUnread,
  };

  return (
    <ChatNotificationContext.Provider value={value}>
      {children}
    </ChatNotificationContext.Provider>
  );
};
