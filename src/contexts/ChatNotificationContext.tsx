import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/components/ui/use-toast";
import { useGroups, useOpenGroupId } from "@/contexts/GroupContext";
import { useMutes } from "@/contexts/MuteContext";
import { useSocket } from "@/contexts/SocketContext";
import { useLoadConversations } from "@/hooks/use-load-conversations";
import {
  describeMessage,
  type Message,
  type ReceiptEvent,
} from "@/lib/messages";
import { rememberReceipt } from "@/lib/receipts";
import { authService } from "@/services/auth";
import { setUnreadBadge } from "@/services/badge";
import { notificationService } from "@/services/notifications";
import { outbox } from "@/services/outbox";

interface ChatNotificationContextType {
  unreadCount: number; // Without muted chats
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

export const ChatNotificationProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const { socket, isConnected } = useSocket();
  const groups = useGroups();
  const openGroupId = useOpenGroupId();
  const { muted, isMuted, isKnown: areMutesKnown } = useMutes();
  const loadConversations = useLoadConversations();
  const { toast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  // Unread messages per person
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [isLoaded, setIsLoaded] = useState(false);

  const openChatUserId =
    location.pathname === "/chat" ? location.state?.chatUser?.id : undefined;
  const isOnMessages = location.pathname === "/messages";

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

  // Only the answer to the newest request counts
  const lastRequestRef = useRef(0);

  const loadUnread = () => {
    const request = ++lastRequestRef.current;
    loadConversations()
      .then((conversations) => {
        if (request !== lastRequestRef.current) return;
        setUnread(
          Object.fromEntries(conversations.map((c) => [c._id, c.unreadCount])),
        );
        setIsLoaded(true);
      })
      .catch((error) => console.error("Error loading unread count:", error));
  };

  // Signed out: the next person starts at 0
  useEffect(() => {
    if (socket) return;
    lastRequestRef.current += 1;
    setUnread({});
    setIsLoaded(false);
  }, [socket]);

  // Also after reconnecting, as messages may have been missed
  useEffect(() => {
    if (isConnected) loadUnread();
  }, [isConnected]);

  useEffect(() => {
    if (!socket) return;
    const handleDelivered = (receipt: ReceiptEvent) =>
      rememberReceipt(receipt, "delivered");
    const handleRead = (receipt: ReceiptEvent) =>
      rememberReceipt(receipt, "read");
    socket.on("messages-delivered", handleDelivered);
    socket.on("messages-read", handleRead);
    return () => {
      socket.off("messages-delivered", handleDelivered);
      socket.off("messages-read", handleRead);
    };
  }, [socket]);

  // Unread messages of blocked people do not count, nor do deleted ones. After a
  // change of contacts, someone may have deleted their account.
  useEffect(() => {
    if (!socket) return;
    const handleChanged = ({ isDeleted }: Message) => {
      if (isDeleted) loadUnread();
    };
    socket.on("blocks-changed", loadUnread);
    socket.on("contacts-changed", loadUnread);
    socket.on("message-changed", handleChanged);
    socket.on("message-removed", loadUnread);
    return () => {
      socket.off("blocks-changed", loadUnread);
      socket.off("contacts-changed", loadUnread);
      socket.off("message-changed", handleChanged);
      socket.off("message-removed", loadUnread);
    };
  }, [socket]);

  useEffect(() => {
    if (!socket) return;

    const handleMessage = (message: Message) => {
      const { senderId, senderName } = message;
      const user = authService.getCurrentUser();
      if (!user || senderId === user.id) return;
      socket.emit("message-received", { senderId }); // Now "delivered"

      const isVisible = document.visibilityState === "visible";
      if (isVisible && openChatUserId === senderId) return; // Being read now

      setUnread((prev) => ({ ...prev, [senderId]: (prev[senderId] ?? 0) + 1 }));

      if (!areMutesKnown || isMuted(senderId)) return;
      if (!isVisible) {
        notificationService.showChatMessageNotification(
          senderName,
          describeMessage(message),
          undefined,
          senderId,
          user.id,
        );
      } else if (!isOnMessages) {
        toast({
          title: senderName,
          description: describeMessage(message),
          duration: 5000,
          // Opening a chat during a call would hang up
          action:
            window.location.pathname === "/call" ? undefined : (
              <ToastAction
                altText="Open chat"
                onClick={() => navigate(`/chat?user=${senderId}`)}
              >
                Open
              </ToastAction>
            ),
        });
      }
    };

    const handleRead = (data: ReceiptEvent) => {
      if (data.userId !== authService.getCurrentUser()?.id) return;
      if (data.hasNewer) {
        loadUnread();
        return;
      }
      setUnread((prev) => ({ ...prev, [data.conversationId]: 0 }));
    };

    socket.on("message", handleMessage);
    socket.on("messages-read", handleRead);
    return () => {
      socket.off("message", handleMessage);
      socket.off("messages-read", handleRead);
    };
  }, [
    socket,
    openChatUserId,
    isOnMessages,
    muted,
    areMutesKnown,
    navigate,
    toast,
  ]);

  // The chat itself also shows this
  useEffect(
    () =>
      outbox.onFailed(({ recipient, groupId, error }) => {
        const openId = groupId ? openGroupId : openChatUserId;
        if (openId === recipient.id) return;
        const url = groupId
          ? `/group?id=${groupId}`
          : `/chat?user=${recipient.id}`;
        toast({
          variant: "destructive",
          title: `Message to ${recipient.username} not sent`,
          description: error,
          action:
            window.location.pathname === "/call" ? undefined : (
              <ToastAction altText="Open chat" onClick={() => navigate(url)}>
                Open
              </ToastAction>
            ),
        });
      }),
    [openChatUserId, openGroupId, navigate, toast],
  );

  // The user is reading this chat: their old notifications are done
  useEffect(() => {
    if (openChatUserId || openGroupId) {
      notificationService.clearChatNotifications();
    }
  }, [openChatUserId, openGroupId]);

  const unreadInChats = Object.entries(unread)
    .filter(([id]) => !isMuted(id))
    .reduce((sum, [, count]) => sum + count, 0);
  // Without a number until it is known which chats are muted
  const unreadCount = areMutesKnown ? unreadInChats + groups.unreadCount : 0;

  // Until the count is known, the icon keeps the number it has
  useEffect(() => {
    const areGroupsKnown = groups.isLoaded || groups.hasFailed;
    const isComplete = isLoaded && areGroupsKnown && areMutesKnown;
    if (isComplete && authService.isAuthenticated()) {
      setUnreadBadge(unreadCount);
    }
  }, [isLoaded, unread, groups.groups, groups.hasFailed, muted, areMutesKnown]); // Every load is new, also after signing in again

  return (
    <ChatNotificationContext.Provider value={{ unreadCount }}>
      {children}
    </ChatNotificationContext.Provider>
  );
};
