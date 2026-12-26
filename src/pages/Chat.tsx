import { useState, useEffect, useLayoutEffect, useRef } from "react";
import {
  ArrowDown,
  ArrowLeft,
  Ban,
  ImagePlus,
  MessageSquare,
  Mic,
  Phone,
  SendHorizontal,
  Video,
} from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import ChatImage from "@/components/ChatImage";
import EmojiPicker from "@/components/EmojiPicker";
import EmptyState from "@/components/EmptyState";
import IconButton from "@/components/IconButton";
import ImageUpload from "@/components/ImageUpload";
import MessageTicks from "@/components/MessageTicks";
import UserAvatar from "@/components/UserAvatar";
import VoiceMessage from "@/components/VoiceMessage";
import VoiceRecorder from "@/components/VoiceRecorder";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { API_CONFIG } from "@/config/env";
import { useBlocks } from "@/contexts/BlockContext";
import { useSocket } from "@/contexts/SocketContext";
import { formatDay, formatDuration, formatTime } from "@/lib/format";
import {
  MAX_MESSAGE_LENGTH,
  PAGE_SIZE,
  applyLatestPage,
  applyReceipt,
  fromHistory,
  mergeMessages,
  type Message,
  type ReceiptEvent,
} from "@/lib/messages";
import { withReceipts } from "@/lib/receipts";
import { cn, createId } from "@/lib/utils";
import { authFetch, authService, type User } from "@/services/auth";
import { blockService } from "@/services/blocks";

// How long to wait for the server before a message counts as not sent
const SEND_TIMEOUT = 10000;

const REFRESH_PAGE_SIZE = 100; // The most the server sends at once

const fromServer = (msg: any) => withReceipts(fromHistory(msg), msg.id);

// An error whose message can be shown to the user
class DeliveryError extends Error {}

const dayOf = (timestamp: string) => new Date(timestamp).toDateString();

// Messages sent shortly after each other are shown as one group
const GROUP_GAP = 5 * 60 * 1000;
const isSameGroup = (a: Message, b: Message) =>
  a.senderId === b.senderId &&
  !a.delivery === !b.delivery &&
  new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime() < GROUP_GAP;

// While a chat is opened from a link
const NoPartner = () => (
  <p role="status" className="m-auto text-sm text-muted-foreground">
    Opening chat...
  </p>
);

const Chat = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { socket, isConnected } = useSocket();
  const { isBlocked, isSaving, block, unblock } = useBlocks();

  // Get chat partner from navigation state
  const { chatUser } = (location.state as { chatUser: User }) || {};
  const blocked = isBlocked(chatUser?.id);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [newMessage, setNewMessage] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [isOnline, setIsOnline] = useState(chatUser?.isOnline ?? false);
  // A new name or photo of the other person, while this chat is open
  const [partnerProfile, setPartnerProfile] = useState<Partial<User>>({});
  const [showImageUpload, setShowImageUpload] = useState(false);
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [hasOlder, setHasOlder] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [hasUnseen, setHasUnseen] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const blockButtonRef = useRef<HTMLButtonElement>(null);
  const unblockButtonRef = useRef<HTMLButtonElement>(null);
  const savingChangeRef = useRef<"block" | "unblock">(); // Started in this tab
  const chatUserIdRef = useRef(chatUser?.id);
  chatUserIdRef.current = chatUser?.id;
  // Scroll handling
  const isNearBottomRef = useRef(true);
  const isLoadingOlderRef = useRef(false); // Scroll events outpace re-renders
  const lastMessageIdRef = useRef<string>();
  const keepDistanceFromBottomRef = useRef<number | null>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout>();
  const listenersSetupRef = useRef(false);
  const chatRoomJoinedRef = useRef(false);
  const statusChangesRef = useRef(0); // Online and offline events received

  useEffect(() => {
    const user = authService.getCurrentUser();
    if (!user) {
      navigate("/");
      return;
    }
    setCurrentUser(user);

    if (!chatUser) {
      openRequestedChat();
      return;
    }

    setIsOnline(chatUser.isOnline ?? false);
    setPartnerProfile({});

    // Start empty when switching to another person
    setMessages([]);
    setHasOlder(false);
    setHasUnseen(false);
    lastMessageIdRef.current = undefined;
    isNearBottomRef.current = true;

    // Load chat history when component mounts
    loadChatHistory(user.id, chatUser.id);

    // Reset refs when chat user changes
    return () => {
      listenersSetupRef.current = false;
      chatRoomJoinedRef.current = false;
    };
  }, [chatUser, location.search, navigate]);

  // People the user blocked are not in the list of users
  const findBlocked = async (userId: string | null) => {
    const people = userId ? await blockService.getBlocked() : [];
    const person = people.find((p) => p.id === userId);
    return person && { ...person, isOnline: false };
  };

  // Links such as /chat?user=<id>, used by notifications
  const openRequestedChat = async () => {
    const userId = new URLSearchParams(location.search).get("user");
    try {
      const users = userId ? await authService.getUsers() : [];
      const user =
        users.find((u) => u.id === userId) ?? (await findBlocked(userId));
      if (user) {
        navigate(`/chat?user=${user.id}`, {
          replace: true,
          state: { chatUser: user },
        });
        return;
      }
    } catch (error) {
      console.error("Error opening chat:", error);
    }
    // Keep a newer page if the user has moved on in the meantime
    if (window.location.pathname === "/chat") navigate("/dashboard");
  };

  // The status passed along when the chat was opened may be old: after a reload,
  // after reconnecting, or after unblocking
  useEffect(() => {
    if (!isConnected || !chatUser || blocked) return;
    let isCurrent = true;
    const changesBefore = statusChangesRef.current;
    authService
      .getUsers()
      .then((users) => {
        // An event that arrived in the meantime is newer than this answer
        if (!isCurrent || statusChangesRef.current !== changesBefore) return;
        const partner = users.find((u) => u.id === chatUser.id);
        setIsOnline(partner?.isOnline ?? false);
      })
      .catch((error) => console.error("Error loading online status:", error));
    return () => {
      isCurrent = false;
    };
  }, [isConnected, chatUser?.id, blocked]);

  // Setup socket event listeners only once
  useEffect(() => {
    if (
      socket &&
      isConnected &&
      currentUser &&
      chatUser &&
      !listenersSetupRef.current
    ) {
      listenersSetupRef.current = true;

      // Join chat room only once
      if (!chatRoomJoinedRef.current) {
        socket.emit("join-chat", {
          userId: currentUser.id,
          chatPartnerId: chatUser.id,
        });

        // Not in a background tab: that happens when the user returns to it
        if (document.visibilityState === "visible") markAsRead();

        chatRoomJoinedRef.current = true;
      }

      // Socket event listeners for chat
      socket.on("message", handleNewMessage);
      socket.on("chat-history", handleChatHistory);
      socket.on("messages-delivered", handleDelivered);
      socket.on("messages-read", handleRead);
      socket.on("typing", handleTyping);
      socket.on("stop-typing", handleStopTyping);
      socket.on("user-online", handleUserOnline);
      socket.on("user-offline", handleUserOffline);
      socket.on("user-updated", handlePartnerProfile);

      return () => {
        // Leave the chat room
        if (socket && currentUser && chatUser) {
          socket.emit("leave-chat", {
            userId: currentUser.id,
            chatPartnerId: chatUser.id,
          });
        }

        socket.off("message", handleNewMessage);
        socket.off("chat-history", handleChatHistory);
        socket.off("messages-delivered", handleDelivered);
        socket.off("messages-read", handleRead);
        socket.off("typing", handleTyping);
        socket.off("stop-typing", handleStopTyping);
        socket.off("user-online", handleUserOnline);
        socket.off("user-offline", handleUserOffline);
        socket.off("user-updated", handlePartnerProfile);
        listenersSetupRef.current = false;
        chatRoomJoinedRef.current = false;
      };
    }
  }, [socket, isConnected, currentUser, chatUser]);

  const scrollToBottom = () => {
    const viewport = viewportRef.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
    isNearBottomRef.current = true;
    setHasUnseen(false);
  };

  useLayoutEffect(() => {
    if (isLoadingHistory) return;

    // Older messages were added above: keep what the user is reading in place
    const viewport = viewportRef.current;
    const distance = keepDistanceFromBottomRef.current;
    if (viewport && distance !== null) {
      viewport.scrollTop = viewport.scrollHeight - distance;
      keepDistanceFromBottomRef.current = null;
      return;
    }

    const last = messages[messages.length - 1];
    if (!last || last.id === lastMessageIdRef.current) return;
    lastMessageIdRef.current = last.id;

    // Do not pull the user away from older messages they are reading
    if (isNearBottomRef.current || last.delivery === "sending") {
      scrollToBottom();
    } else if (last.senderId === chatUser?.id) {
      setHasUnseen(true);
    }
  }, [messages, isLoadingHistory]);

  const handleScroll = (event: React.UIEvent<HTMLElement>) => {
    const viewport = event.currentTarget;
    const distance =
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    isNearBottomRef.current = distance < 100;
    if (isNearBottomRef.current) setHasUnseen(false);
    if (viewport.scrollTop < 100 && hasOlder) loadOlderMessages();
  };

  const loadChatHistory = async (userId: string, partnerId: string) => {
    try {
      setIsLoadingHistory(true);
      const response = await authFetch(
        `${API_CONFIG.BASE_URL}/chat/${userId}/${partnerId}`,
      );
      if (!response.ok) throw new Error(`Status ${response.status}`);
      const history = await response.json();
      if (chatUserIdRef.current === partnerId) handleChatHistory(history);
    } catch (error) {
      console.error("Error loading chat history:", error);
      toast({
        title: "Messages could not be loaded",
        description: "Check your connection and reload the page.",
        variant: "destructive",
      });
    } finally {
      setIsLoadingHistory(false);
    }
  };

  // The newest messages: on opening the chat and after every reconnect
  const handleChatHistory = (history: any[]) => {
    const latest = history.map(fromServer).filter(isInThisChat);
    if (latest.length !== history.length) return; // Reply for a previous chat
    setMessages((prev) => applyLatestPage(prev, latest));
    setHasOlder(latest.length >= PAGE_SIZE);
    setIsLoadingHistory(false);
    if (latest.length >= PAGE_SIZE) refreshOlderTicks(latest[0]);
  };

  const fetchBefore = async (messageId: string, limit: number) => {
    const ownId = authService.getCurrentUser()?.id;
    const response = await authFetch(
      `${API_CONFIG.BASE_URL}/chat/${ownId}/${chatUserIdRef.current}` +
        `?limit=${limit}&before=${messageId}`,
    );
    if (!response.ok) throw new Error(`Status ${response.status}`);
    return (await response.json()).map(fromServer) as Message[];
  };

  // Messages above the newest page may have been read while the connection was
  // lost. Only updates ticks: what is shown stays where it is.
  const refreshOlderTicks = async (oldestLoaded: Message) => {
    const partnerId = chatUserIdRef.current;
    const oldestUnread = messagesRef.current.find(
      (m) => !m.delivery && m.senderId !== partnerId && m.status !== "read",
    );
    if (!oldestUnread) return;
    try {
      let oldest = oldestLoaded;
      while (new Date(oldestUnread.timestamp) < new Date(oldest.timestamp)) {
        const page = await fetchBefore(oldest.id, REFRESH_PAGE_SIZE);
        if (page.length === 0 || chatUserIdRef.current !== partnerId) return;
        setMessages((prev) => {
          const shown = new Set(prev.map((m) => m.id));
          return mergeMessages(
            prev,
            page.filter((m) => shown.has(m.id)),
          );
        });
        oldest = page[0];
      }
    } catch (error) {
      console.error("Error refreshing message status:", error);
    }
  };

  const loadOlderMessages = async () => {
    const oldest = messages.find((m) => !m.delivery);
    if (isLoadingOlderRef.current || !oldest || !currentUser) return;

    const partnerId = chatUser.id;
    isLoadingOlderRef.current = true;
    setIsLoadingOlder(true);
    try {
      const older = await fetchBefore(oldest.id, PAGE_SIZE);
      if (chatUserIdRef.current !== partnerId) return;

      const viewport = viewportRef.current;
      if (viewport && older.length > 0) {
        keepDistanceFromBottomRef.current =
          viewport.scrollHeight - viewport.scrollTop;
      }
      setMessages((prev) => mergeMessages(prev, older));
      setHasOlder(older.length >= PAGE_SIZE);
    } catch (error) {
      console.error("Error loading older messages:", error);
      toast({
        title: "Could not load older messages",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      isLoadingOlderRef.current = false;
      setIsLoadingOlder(false);
    }
  };

  // This socket receives the user's messages from every conversation
  const isInThisChat = (message: Message) => {
    const ownId = authService.getCurrentUser()?.id;
    const partnerId =
      message.senderId === ownId ? message.recipientId : message.senderId;
    return partnerId === chatUserIdRef.current;
  };

  const markAsRead = () => {
    if (chatUser) socket?.emit("mark-messages-read", { senderId: chatUser.id });
  };

  // Blocked or unblocked, possibly in another tab
  const wasBlockedRef = useRef(false);
  useEffect(() => {
    if (blocked) {
      setShowImageUpload(false);
      setShowVoiceRecorder(false);
      setPartnerTyping(false);
    } else if (
      wasBlockedRef.current &&
      document.visibilityState === "visible"
    ) {
      markAsRead();
    }
    wasBlockedRef.current = blocked;
  }, [blocked]);

  // The button that was pressed is gone or was disabled. Continue from there
  // instead of the top of the page, unless the user has moved on.
  useEffect(() => {
    const change = savingChangeRef.current;
    if (isSaving || !change) return;
    savingChangeRef.current = undefined;
    if (document.activeElement !== document.body) return;
    if (blocked) unblockButtonRef.current?.focus();
    else if (change === "unblock") inputRef.current?.focus();
    else blockButtonRef.current?.focus();
  }, [isSaving, blocked]);

  const blockPartner = () => {
    savingChangeRef.current = "block";
    block(chatUser);
  };

  const unblockPartner = () => {
    savingChangeRef.current = "unblock";
    unblock(chatUser);
  };

  // Messages that arrived while the tab was in the background
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") markAsRead();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [socket, chatUser]);

  const handleNewMessage = (message: Message) => {
    if (!isInThisChat(message)) return;
    if (
      message.senderId === chatUser?.id &&
      document.visibilityState === "visible"
    ) {
      markAsRead();
    }
    setMessages((prev) =>
      mergeMessages(prev, [withReceipts(message, message.id)]),
    );
  };

  const handleDelivered = (receipt: ReceiptEvent) =>
    setMessages((prev) => applyReceipt(prev, receipt, "delivered"));

  const handleRead = (receipt: ReceiptEvent) =>
    setMessages((prev) => applyReceipt(prev, receipt, "read"));

  const handleTyping = (data: { userId: string; userName: string }) => {
    if (data.userId === chatUser?.id) {
      setPartnerTyping(true);
      // Clear typing indicator after 3 seconds
      setTimeout(() => setPartnerTyping(false), 3000);
    }
  };

  const handleStopTyping = (data: { userId: string }) => {
    if (data.userId === chatUser?.id) {
      setPartnerTyping(false);
    }
  };

  const handleUserOnline = (userData: User) => {
    if (userData.id === chatUser?.id) {
      statusChangesRef.current += 1;
      setIsOnline(true);
    }
  };

  const handlePartnerProfile = ({ id, username, avatar }: User) => {
    if (id === chatUser?.id) setPartnerProfile({ username, avatar });
  };

  const handleUserOffline = (userData: { id: string }) => {
    if (userData.id === chatUser?.id) {
      statusChangesRef.current += 1;
      setIsOnline(false);
    }
  };

  const updateUnsent = (clientId: string, changes: Partial<Message>) =>
    setMessages((prev) =>
      prev.map((m) =>
        m.delivery && m.clientId === clientId ? { ...m, ...changes } : m,
      ),
    );

  const uploadRecording = async (recording: Blob): Promise<string> => {
    const formData = new FormData();
    formData.append("audio", recording, "voice-message.webm");
    const response = await authFetch(`${API_CONFIG.BASE_URL}/upload/audio`, {
      method: "POST",
      body: formData,
    }).catch(() => null);
    if (!response?.ok) {
      throw new DeliveryError("The recording could not be uploaded.");
    }
    return (await response.json()).audioUrl;
  };

  // Shows the message right away and keeps it, marked as not sent, if the
  // server does not confirm it. Also used to retry.
  const deliver = async (message: Message) => {
    const clientId = message.clientId!;
    const recipientId = message.recipientId;
    setMessages((prev) =>
      mergeMessages(prev, [
        { ...message, delivery: "sending", error: undefined },
      ]),
    );

    try {
      let { audioUrl } = message;
      if (message.upload) {
        audioUrl = await uploadRecording(message.upload);
        // Do not upload again if only the next step fails
        updateUnsent(clientId, { audioUrl, upload: undefined });
      }
      if (!socket) throw new Error("No connection");

      const reply = await socket
        .timeout(SEND_TIMEOUT)
        .emitWithAck("send-message", {
          recipientId,
          message: {
            clientId,
            content: message.content,
            type: message.type,
            imageUrl: message.imageUrl,
            publicId: message.publicId,
            caption: message.caption,
            audioUrl,
            duration: message.duration,
          },
        });
      if (!reply.ok) throw new DeliveryError(reply.error);
      handleNewMessage(reply.message);
    } catch (error) {
      console.error("Error sending message:", error);
      updateUnsent(clientId, {
        delivery: "failed",
        error:
          error instanceof DeliveryError
            ? error.message
            : "Check your connection and try again.",
      });
    }
  };

  const sendNew = (
    message: Pick<Message, "content" | "type"> & Partial<Message>,
  ) => {
    if (!currentUser || !chatUser) return;
    const clientId = createId();
    deliver({
      id: clientId,
      clientId,
      senderId: currentUser.id,
      senderName: currentUser.username,
      recipientId: chatUser.id,
      timestamp: new Date().toISOString(),
      ...message,
    });
  };

  const discardUnsent = (clientId: string) =>
    setMessages((prev) =>
      prev.filter((m) => !(m.delivery && m.clientId === clientId)),
    );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Enter also confirms a suggestion when typing e.g. Japanese
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      sendMessage(e);
    }
  };

  const sendMessage = (e: React.SyntheticEvent) => {
    e.preventDefault();
    const content = newMessage.trim();
    if (!content || !isConnected) return;

    sendNew({ content, type: "text" });
    setNewMessage("");
    stopTyping();
  };

  const sendImage = (imageUrl: string, publicId: string, caption?: string) => {
    sendNew({
      content: caption || "Photo",
      type: "image",
      imageUrl,
      publicId,
      caption,
    });
    setShowImageUpload(false);
  };

  const sendVoiceMessage = (recording: Blob, duration: number) => {
    sendNew({
      content: `Voice message (${formatDuration(duration)})`,
      type: "voice",
      audioUrl: URL.createObjectURL(recording),
      upload: recording,
      duration,
    });
    setShowVoiceRecorder(false);
  };

  const addEmoji = (emoji: string) => {
    setNewMessage((prev) => prev + emoji);
    inputRef.current?.focus();
  };

  // Grow with the text, up to the limit set in the styles
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight + 2}px`;
  }, [newMessage, blocked]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setNewMessage(e.target.value);

    // Handle typing indicator
    if (e.target.value && !isTyping && socket && currentUser && isConnected) {
      setIsTyping(true);
      socket.emit("typing", {
        recipientId: chatUser?.id,
        userId: currentUser.id,
        userName: currentUser.username,
      });
    }

    // Clear existing timeout
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    // Set new timeout to stop typing
    typingTimeoutRef.current = setTimeout(() => {
      stopTyping();
    }, 1000);
  };

  const stopTyping = () => {
    if (socket && currentUser && isTyping && isConnected) {
      setIsTyping(false);
      socket.emit("stop-typing", {
        recipientId: chatUser?.id,
        userId: currentUser.id,
      });
    }
  };

  const startVoiceCall = () => {
    navigate("/call", {
      state: {
        targetUser: chatUser,
        isIncoming: false,
        isVideoCall: false,
      },
    });
  };

  const startVideoCall = () => {
    navigate("/call", {
      state: {
        targetUser: chatUser,
        isIncoming: false,
        isVideoCall: true,
      },
    });
  };

  if (!chatUser) return <NoPartner />;

  const partner = { ...chatUser, ...partnerProfile };

  const isOwn = (message: Message) => message.senderId === currentUser?.id;

  const renderMessage = (message: Message, index: number) => {
    const previous = messages[index - 1];
    const next = messages[index + 1];
    const startsDay =
      !previous || dayOf(previous.timestamp) !== dayOf(message.timestamp);
    const startsGroup = startsDay || !isSameGroup(previous, message);
    const endsGroup =
      !next ||
      dayOf(next.timestamp) !== dayOf(message.timestamp) ||
      !isSameGroup(message, next);
    const own = isOwn(message);

    return (
      <li key={message.id}>
        {startsDay && (
          <p className="pb-2 pt-6 text-center text-xs font-medium text-muted-foreground">
            {formatDay(message.timestamp)}
          </p>
        )}
        <div
          className={cn(
            "flex flex-col",
            own ? "items-end" : "items-start",
            startsGroup ? "mt-4" : "mt-1",
          )}
        >
          <div
            className={cn(
              "flex w-full items-end gap-1",
              own ? "justify-end" : "justify-start",
            )}
          >
            <div
              className={cn(
                "max-w-[85%] overflow-hidden rounded-2xl sm:max-w-[70%]",
                own
                  ? "bg-primary text-primary-foreground"
                  : "border bg-card text-card-foreground",
                // The last bubble of a group points to its sender
                endsGroup && (own ? "rounded-br-md" : "rounded-bl-md"),
                message.type === "image" && "p-1",
                message.delivery === "sending" && "opacity-70",
              )}
            >
              {message.type === "image" ? (
                <ChatImage
                  imageUrl={message.imageUrl || message.content}
                  caption={message.caption}
                />
              ) : message.type === "voice" ? (
                <VoiceMessage
                  audioUrl={message.audioUrl || message.content}
                  duration={message.duration || 0}
                  isOwn={own}
                />
              ) : (
                <p className="whitespace-pre-wrap break-words px-3.5 py-2 text-[15px] leading-snug">
                  {message.content}
                </p>
              )}
            </div>
            {own &&
              (message.delivery ? (
                <span className="w-4 shrink-0" /> // Room for the ticks
              ) : (
                <MessageTicks status={message.status} />
              ))}
          </div>

          {message.delivery === "sending" && (
            <p className="mt-1 px-1 text-xs text-muted-foreground">
              Sending...
            </p>
          )}
          {message.delivery === "failed" && (
            <div
              role="alert"
              className="mt-1 flex flex-wrap items-center justify-end gap-x-3 px-1 text-xs text-destructive"
            >
              <span>Not sent. {message.error}</span>
              <button
                type="button"
                className="font-semibold underline underline-offset-2"
                onClick={() => deliver(message)}
              >
                Retry
              </button>
              <button
                type="button"
                className="font-semibold underline underline-offset-2"
                onClick={() => discardUnsent(message.clientId!)}
              >
                Delete
              </button>
            </div>
          )}
          {endsGroup && !message.delivery && (
            <time
              dateTime={message.timestamp}
              className="mt-1 px-1 text-xs text-muted-foreground"
            >
              {formatTime(message.timestamp)}
            </time>
          )}
        </div>
      </li>
    );
  };

  return (
    <>
      <header className="flex h-16 shrink-0 items-center gap-2 border-b bg-card px-2 sm:gap-3 sm:px-4">
        <IconButton
          label="Back to messages"
          onClick={() => navigate("/messages")}
          className="lg:hidden"
        >
          <ArrowLeft />
        </IconButton>
        <UserAvatar user={partner} online={isOnline && !blocked} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold leading-tight">
            {partner.username}
          </h1>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {blocked
              ? "Blocked"
              : partnerTyping
                ? "Typing..."
                : isOnline
                  ? "Online"
                  : "Offline"}
          </p>
        </div>
        {!blocked && (
          <div className="flex shrink-0 sm:gap-1">
            <IconButton
              label="Voice call"
              onClick={startVoiceCall}
              disabled={!isConnected}
            >
              <Phone />
            </IconButton>
            <IconButton
              label="Video call"
              onClick={startVideoCall}
              disabled={!isConnected}
            >
              <Video />
            </IconButton>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <IconButton
                  ref={blockButtonRef}
                  label={`Block ${partner.username}`}
                  disabled={isSaving}
                >
                  <Ban />
                </IconButton>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Block {partner.username}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    They can't message or call you, and they won't be told. You
                    can unblock them here or in Settings.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={blockPartner}>
                    Block
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        )}
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={viewportRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto px-4 pb-4 [overflow-anchor:none]"
        >
          {isLoadingHistory ? (
            <p
              role="status"
              className="py-16 text-center text-sm text-muted-foreground"
            >
              Loading messages...
            </p>
          ) : messages.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="No messages yet"
              description={
                blocked ? undefined : `Say hello to ${partner.username}.`
              }
            />
          ) : (
            <div className="mx-auto max-w-3xl">
              {hasOlder && (
                <div className="flex justify-center pt-4">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={loadOlderMessages}
                    disabled={isLoadingOlder}
                  >
                    {isLoadingOlder ? "Loading..." : "Load older messages"}
                  </Button>
                </div>
              )}
              <ul>{messages.map(renderMessage)}</ul>
            </div>
          )}
        </div>
        {hasUnseen && (
          <Button
            size="sm"
            onClick={scrollToBottom}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full shadow-lg"
          >
            <ArrowDown />
            New messages
          </Button>
        )}
      </div>

      {blocked ? (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <p className="min-w-0 break-words text-sm text-muted-foreground">
            You blocked {partner.username}.
          </p>
          <Button
            ref={unblockButtonRef}
            variant="outline"
            onClick={unblockPartner}
            disabled={isSaving}
          >
            Unblock
          </Button>
        </div>
      ) : (
        <form
          onSubmit={sendMessage}
          className="shrink-0 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <div className="mx-auto flex max-w-3xl items-end gap-1">
            <IconButton
              label="Send a photo"
              onClick={() => setShowImageUpload(true)}
              disabled={!isConnected}
              className="shrink-0 text-muted-foreground"
            >
              <ImagePlus />
            </IconButton>
            <EmojiPicker onEmojiSelect={addEmoji} />
            <Textarea
              ref={inputRef}
              rows={1}
              value={newMessage}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              aria-label={`Message ${partner.username}`}
              placeholder="Write a message"
              maxLength={MAX_MESSAGE_LENGTH}
              className="max-h-36 min-h-10 flex-1 resize-none bg-background py-2"
            />
            {newMessage.trim() ? (
              <Button
                type="submit"
                size="icon"
                aria-label="Send"
                disabled={!isConnected}
                className="ml-1 shrink-0"
              >
                <SendHorizontal />
              </Button>
            ) : (
              <IconButton
                label="Record a voice message"
                onClick={() => setShowVoiceRecorder(true)}
                disabled={!isConnected}
                className="ml-1 shrink-0 text-muted-foreground"
              >
                <Mic />
              </IconButton>
            )}
          </div>
        </form>
      )}

      <ImageUpload
        isOpen={showImageUpload}
        onClose={() => setShowImageUpload(false)}
        onImageSend={sendImage}
      />
      <VoiceRecorder
        isOpen={showVoiceRecorder}
        onClose={() => setShowVoiceRecorder(false)}
        onVoiceSend={sendVoiceMessage}
      />
    </>
  );
};

export default Chat;
