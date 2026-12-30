import { useState, useEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, Phone, Video } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import DeleteMessageDialog from "@/components/DeleteMessageDialog";
import IconButton from "@/components/IconButton";
import MessageComposer, {
  type MessageDraft,
} from "@/components/MessageComposer";
import MessageList, { type MessageListHandle } from "@/components/MessageList";
import MessageMenu from "@/components/MessageMenu";
import MessageQuote from "@/components/MessageQuote";
import MessageReactions from "@/components/MessageReactions";
import { PersonMenu, usePersonDialogs } from "@/components/PersonMenu";
import UserAvatar from "@/components/UserAvatar";
import MessageRow from "@/components/MessageRow";
import ReactionPicker from "@/components/ReactionPicker";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { API_CONFIG } from "@/config/env";
import { useBlocks } from "@/contexts/BlockContext";
import { useContacts } from "@/contexts/ContactContext";
import { useSocket } from "@/contexts/SocketContext";
import { useOutbox } from "@/hooks/use-outbox";
import { getDraft, setDraft } from "@/lib/drafts";
import type { OutboxMessage } from "@/lib/outbox";
import {
  PAGE_SIZE,
  applyChange,
  applyReaction,
  applyLatestPage,
  applyReceipt,
  fromHistory,
  mergeMessages,
  refreshPage,
  toQuote,
  withUnsent,
  type Message,
  type Quote,
  type ReactionEvent,
  type ReceiptEvent,
} from "@/lib/messages";
import { withReceipts } from "@/lib/receipts";
import { createId } from "@/lib/utils";
import { authFetch, authService, type User } from "@/services/auth";
import { blockService } from "@/services/blocks";
import { chatState } from "@/services/chat";
import { contactService } from "@/services/contacts";
import { messageService } from "@/services/messages";
import { outbox } from "@/services/outbox";

const REFRESH_PAGE_SIZE = 100; // The most the server sends at once

const fromServer = (msg: any) => withReceipts(fromHistory(msg), msg.id);

interface Target {
  action: "reply" | "edit";
  message: Message; // As it was then. It may not be loaded any more.
}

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
  const { isBlocked, isSaving, unblock } = useBlocks();
  const contacts = useContacts();

  // Get chat partner from navigation state
  const state = location.state as ReturnType<typeof chatState> | null;
  const isOwnState = state?.viewerId === authService.getCurrentUser()?.id;
  const chatUser = isOwnState ? state?.chatUser : undefined;
  const blocked = isBlocked(chatUser?.id);
  // False if one of the two removed the other
  const [isContact, setIsContact] = useState(chatUser?.isContact ?? true);
  const canWrite = !blocked && isContact;

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  // As the server has them
  const [savedMessages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef(savedMessages);
  messagesRef.current = savedMessages;
  const unsentMessages = useOutbox();
  const messages = useMemo(
    () =>
      withUnsent(
        savedMessages,
        unsentMessages.filter((m) => m.recipientId === chatUser?.id),
      ),
    [savedMessages, unsentMessages, chatUser?.id],
  );
  const [newMessage, setNewMessage] = useState("");
  // The message being answered or edited
  const [target, setTarget] = useState<Target | null>(null);
  const targetMessage =
    savedMessages.find((m) => m.id === target?.message.id) ?? target?.message;
  const isEditing = target?.action === "edit";
  // What the user was writing before editing started
  const draftRef = useRef<{ text: string; reply: Target | null }>({
    text: "",
    reply: null,
  });
  const shownUserIdRef = useRef<string>();
  const [deleting, setDeleting] = useState<Message | null>(null);
  const [highlightedId, setHighlightedId] = useState<string>();
  const [isTyping, setIsTyping] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [isOnline, setIsOnline] = useState(chatUser?.isOnline ?? false);
  // A new name or photo of the other person, while this chat is open
  const [partnerProfile, setPartnerProfile] = useState<Partial<User>>({});
  const [reactingTo, setReactingTo] = useState<Message | null>(null);
  // The user\'s own reactions the server has not confirmed yet, by message
  const [savingReactions, setSavingReactions] = useState<
    Record<string, string | null>
  >({});
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [hasOlder, setHasOlder] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const listRef = useRef<MessageListHandle>(null);
  // A new list for every chat that is opened, at its newest message
  const [listKey, setListKey] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const unblockButtonRef = useRef<HTMLButtonElement>(null);
  const barButtonRef = useRef<HTMLButtonElement>(null); // While not contacts
  const { open: openPersonDialog, dialogs: personDialogs } = usePersonDialogs({
    hasChat: true,
    onClosed: (button) => button.focus(),
  });
  const isUnblockingRef = useRef(false); // Started in this tab
  const chatUserIdRef = useRef(chatUser?.id);
  chatUserIdRef.current = chatUser?.id;
  const isLoadingOlderRef = useRef(false); // Scroll events outpace re-renders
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
    setIsContact(chatUser.isContact ?? true);
    setPartnerProfile({});

    // Start empty when switching to another person, who has their own draft
    shownUserIdRef.current = chatUser.id;
    setNewMessage(getDraft(chatUser.id));
    setTarget(null);
    setDeleting(null);
    setMessages([]);
    setHasOlder(false);
    setListKey((prev) => prev + 1);

    // Load chat history when component mounts
    loadChatHistory(user.id, chatUser.id);

    // Reset refs when chat user changes
    return () => {
      listenersSetupRef.current = false;
      chatRoomJoinedRef.current = false;
    };
  }, [chatUser, location.search, navigate]);

  // Must come after the effect above, which changes whose draft this is
  useEffect(() => {
    if (shownUserIdRef.current && !isEditing) {
      setDraft(shownUserIdRef.current, newMessage);
    }
  }, [newMessage, isEditing]);

  // The list of users only has contacts, without the ones the user blocked. There
  // can be an old chat with others, and a message that was not sent can be to
  // anyone.
  const findOther = async (userId: string | null) => {
    const people = userId ? await blockService.getBlocked() : [];
    const person =
      people.find((p) => p.id === userId) ??
      outbox.getMessages().find((m) => m.recipientId === userId)?.recipient ??
      (userId ? await contactService.getPerson(userId) : null);
    return person && { ...person, isOnline: false };
  };

  // Links such as /chat?user=<id>, used by notifications
  const openRequestedChat = async () => {
    const userId = new URLSearchParams(location.search).get("user");
    // The user may have moved on in the meantime
    const isStillHere = () =>
      window.location.pathname === "/chat" &&
      window.location.search === location.search;
    try {
      const users = userId ? await authService.getUsers() : [];
      const user =
        users.find((u) => u.id === userId) ?? (await findOther(userId));
      if (!isStillHere()) return;
      if (user) {
        navigate(`/chat?user=${user.id}`, {
          replace: true,
          state: chatState(user as User),
        });
        return;
      }
    } catch (error) {
      console.error("Error opening chat:", error);
    }
    if (isStillHere()) navigate("/dashboard");
  };

  // The status passed along when the chat was opened may be old: after a reload,
  // after reconnecting, or after unblocking. Contacts can change at any time.
  useEffect(() => {
    if (!socket || !isConnected || !chatUser || blocked) return;
    let lastRequest = 0;
    const load = async () => {
      const request = ++lastRequest;
      const changesBefore = statusChangesRef.current;
      try {
        const users = await authService.getUsers();
        if (request !== lastRequest) return;
        const partner = users.find((u) => u.id === chatUser.id);
        setIsContact(!!partner);
        // An event that arrived in the meantime is newer than this answer
        if (partner && statusChangesRef.current !== changesBefore) return;
        setIsOnline(partner?.isOnline ?? false);
        if (partner) return;

        const hasUnsent = outbox
          .getMessages()
          .some((m) => m.recipientId === chatUser.id);
        if (hasUnsent || (await contactService.getPerson(chatUser.id))) return;
        if (request !== lastRequest) return;
        // The account was deleted, and the chat with it
        toast({ title: "This chat is no longer available" });
        navigate("/messages", { replace: true });
      } catch (error) {
        console.error("Error loading online status:", error);
      }
    };
    load();
    socket.on("contacts-changed", load);
    return () => {
      lastRequest = -1;
      socket.off("contacts-changed", load);
    };
  }, [socket, isConnected, chatUser?.id, blocked]);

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
      socket.on("message-changed", handleChanged);
      socket.on("message-removed", handleRemoved);
      socket.on("message-reaction", handleReaction);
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
        socket.off("message-changed", handleChanged);
        socket.off("message-removed", handleRemoved);
        socket.off("message-reaction", handleReaction);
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
        description: "They appear when you are back online.",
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
    if (latest.length >= PAGE_SIZE) refreshOlder(latest[0]);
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

  // Messages above the newest page may have been read, edited or deleted while
  // the connection was lost. Only updates what is shown.
  const refreshOlder = async (oldestLoaded: Message) => {
    const partnerId = chatUserIdRef.current;
    const [oldestShown] = messagesRef.current;
    if (!oldestShown) return;
    try {
      let oldest = oldestLoaded;
      while (new Date(oldestShown.timestamp) < new Date(oldest.timestamp)) {
        const page = await fetchBefore(oldest.id, REFRESH_PAGE_SIZE);
        if (chatUserIdRef.current !== partnerId) return;
        const next = oldest;
        setMessages((prev) => refreshPage(prev, page, next));
        if (page.length === 0) return;
        oldest = page[0];
      }
    } catch (error) {
      console.error("Error refreshing older messages:", error);
    }
  };

  const loadOlderMessages = async () => {
    const [oldest] = messagesRef.current;
    if (isLoadingOlderRef.current || !oldest || !currentUser) return;

    const partnerId = chatUser.id;
    isLoadingOlderRef.current = true;
    setIsLoadingOlder(true);
    try {
      const older = await fetchBefore(oldest.id, PAGE_SIZE);
      if (chatUserIdRef.current !== partnerId) return;

      if (older.length > 0) listRef.current?.keepPosition();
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

  // Blocked, removed or the opposite, possibly in another tab
  const couldWriteRef = useRef(true);
  useEffect(() => {
    if (!canWrite) {
      setReactingTo(null);
      setPartnerTyping(false);
      // The text box had the focus and is gone
      if (couldWriteRef.current && document.activeElement === document.body) {
        barButtonRef.current?.focus();
      }
    } else if (
      !couldWriteRef.current &&
      document.visibilityState === "visible"
    ) {
      markAsRead();
    }
    couldWriteRef.current = canWrite;
  }, [canWrite]);

  // The button that was pressed is gone or was disabled. Continue from there
  // instead of the top of the page, unless the user has moved on.
  useEffect(() => {
    if (isSaving || !isUnblockingRef.current) return;
    isUnblockingRef.current = false;
    if (document.activeElement !== document.body) return;
    if (blocked) unblockButtonRef.current?.focus();
    else inputRef.current?.focus();
  }, [isSaving, blocked]);

  const isAcceptingRef = useRef(false); // Started in this tab
  useEffect(() => {
    if (!canWrite || !isAcceptingRef.current) return;
    isAcceptingRef.current = false;
    if (document.activeElement === document.body) inputRef.current?.focus();
  }, [canWrite]);

  const unblockPartner = () => {
    isUnblockingRef.current = true;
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

  // Confirmed by the server. Shown at once, before it leaves the outbox.
  useEffect(
    () => outbox.onSent((m) => flushSync(() => handleNewMessage(m))),
    [socket, chatUser],
  );

  const handleChanged = (message: Message) => {
    setMessages((prev) => applyChange(prev, withReceipts(message, message.id)));
    setTarget((prev) =>
      prev?.message.id === message.id ? { ...prev, message } : prev,
    );
  };

  const removeMessage = (messageId: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    setTarget((prev) =>
      prev?.message.id === messageId
        ? { ...prev, message: { ...prev.message, isDeleted: true } }
        : prev,
    );
  };

  const handleRemoved = ({ messageId }: { messageId: string }) =>
    removeMessage(messageId);

  const handleReaction = (event: ReactionEvent) =>
    setMessages((prev) => applyReaction(prev, event));

  // Shown right away, and corrected if the server refuses it
  const react = async (message: Message, emoji: string | null) => {
    if (message.id in savingReactions) return;
    setSavingReactions((prev) => ({ ...prev, [message.id]: emoji }));
    try {
      handleChanged(await messageService.react(message.id, emoji));
    } catch (error) {
      toast({
        title: "Reaction not saved",
        description: (error as Error).message,
        variant: "destructive",
      });
    } finally {
      setSavingReactions(({ [message.id]: _, ...others }) => others);
    }
  };

  // Those to show, the user's own last
  const reactionsOf = ({ id, reactions = [] }: Message) => {
    const ownId = currentUser?.id;
    const own =
      id in savingReactions
        ? savingReactions[id]
        : reactions.find((r) => r.userId === ownId)?.emoji;
    const theirs = reactions.find((r) => r.userId !== ownId)?.emoji;
    return { own, theirs };
  };

  // Back to writing a new message
  const leaveTarget = () => {
    if (isEditing) setNewMessage(draftRef.current.text);
    setTarget(isEditing ? draftRef.current.reply : null);
  };

  const startReply = (message: Message) => {
    leaveTarget();
    setTarget({ action: "reply", message });
    inputRef.current?.focus();
  };

  const startEdit = (message: Message, content = message.content) => {
    if (!isEditing) {
      Object.assign(draftRef.current, { text: newMessage, reply: target });
    }
    setTarget({ action: "edit", message });
    setNewMessage(content);
    inputRef.current?.focus();
  };

  // It was deleted in the meantime, or writing is no longer possible
  const isTargetGone =
    targetMessage?.isDeleted || (target !== null && !canWrite);
  useEffect(() => {
    if (isTargetGone) leaveTarget();
  }, [isTargetGone, target]);

  // As it is once an edit was saved or refused
  const latestRef = useRef({ isEditing, startEdit });
  latestRef.current = { isEditing, startEdit };

  // The user can go on writing meanwhile
  const saveEdit = async (message: Message, content: string) => {
    leaveTarget();
    try {
      handleChanged(await messageService.edit(message.id, content));
    } catch (error) {
      toast({
        title: "Message could not be changed",
        description: (error as Error).message,
        variant: "destructive",
      });
      // Nothing written is lost: what is in the box now becomes the draft
      const { isEditing, startEdit } = latestRef.current;
      const isSameChat =
        chatUserIdRef.current === message.recipientId && !isEditing;
      if (isSameChat) startEdit(message, content);
    }
  };

  const goToMessage = (messageId: string) => {
    const row = document.getElementById(`message-${messageId}`);
    row?.scrollIntoView({ block: "center" });
    row?.focus({ preventScroll: true });
    setHighlightedId(messageId);
  };
  useEffect(() => {
    if (!highlightedId) return;
    const timeout = setTimeout(() => setHighlightedId(undefined), 1500);
    return () => clearTimeout(timeout);
  }, [highlightedId]);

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

  // Shown right away, and sent as soon as there is a connection
  const sendNew = (message: MessageDraft) => {
    if (!currentUser || !chatUser) return;
    const clientId = createId();
    outbox.add({
      id: clientId,
      clientId,
      senderId: currentUser.id,
      senderName: currentUser.username,
      recipientId: chatUser.id,
      recipient: {
        id: chatUser.id,
        username: partner.username,
        avatar: partner.avatar,
      },
      timestamp: new Date().toISOString(),
      replyTo:
        target?.action === "reply" && targetMessage
          ? toQuote(targetMessage)
          : undefined,
      ...message,
    });
    if (target?.action === "reply") setTarget(null);
  };

  const sendMessage = () => {
    const content = newMessage.trim();
    if (!content) return;
    if (isEditing) {
      saveEdit(targetMessage!, content);
      return;
    }

    sendNew({ content, type: "text" });
    setNewMessage("");
    stopTyping();
  };

  const handleInputChange = (text: string) => {
    setNewMessage(text);

    // Handle typing indicator
    if (
      text &&
      !isEditing &&
      !isTyping &&
      socket &&
      currentUser &&
      isConnected
    ) {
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

  const focusInput = (event: Event) => {
    event.preventDefault();
    (inputRef.current ?? unblockButtonRef.current)?.focus();
  };

  if (!chatUser) return <NoPartner />;

  const partner = { ...chatUser, ...partnerProfile };

  // What the user can do while they are not contacts
  const isPartner = ({ id }: { id: string }) => id === partner.id;
  const contactStep = contacts.incoming.some(isPartner)
    ? {
        text: `${partner.username} wants to add you as a contact.`,
        label: "Accept",
        run: contacts.accept,
      }
    : contacts.outgoing.some(isPartner)
      ? {
          text: `Waiting for ${partner.username} to accept your request.`,
          label: "Cancel request",
          run: contacts.withdraw,
        }
      : {
          text: `You and ${partner.username} are not contacts.`,
          label: "Add contact",
          run: contacts.add,
        };

  // Replies that are not sent yet do not hear of changes to the original
  const currentQuote = (quote: Quote): Quote => {
    const original = savedMessages.find((m) => m.id === quote.id);
    if (!original) return quote;
    return original.isDeleted
      ? { id: quote.id, isDeleted: true }
      : toQuote(original);
  };

  const nameOf = (userId?: string) =>
    userId === currentUser?.id ? "You" : partner.username;

  const isOwn = (message: Message) => message.senderId === currentUser?.id;

  const renderMessage = (message: Message, index: number) => {
    const own = isOwn(message);
    const reactions = reactionsOf(message);
    const { replyTo } = message;
    return (
      <MessageRow
        key={message.clientId ?? message.id}
        message={message}
        previous={messages[index - 1]}
        next={messages[index + 1]}
        isOwn={own}
        isHighlighted={message.id === highlightedId}
        onButtonGone={() => inputRef.current?.focus()}
        menu={
          <MessageMenu
            message={message}
            isOwn={own}
            canWrite={canWrite}
            ownReaction={reactions.own}
            onReact={(emoji) => react(message, emoji)}
            onMoreReactions={() => setReactingTo(message)}
            onReply={() => startReply(message)}
            onEdit={() => startEdit(message)}
            onDelete={() => setDeleting(message)}
          />
        }
        quote={
          replyTo && (
            <MessageQuote
              quote={currentQuote(replyTo)}
              title={
                <>
                  <span className="sr-only">Reply to </span>
                  {nameOf(replyTo.senderId)}
                </>
              }
              isInBubble={own}
              onClick={
                savedMessages.some((m) => m.id === replyTo.id)
                  ? () => goToMessage(replyTo.id)
                  : undefined
              }
            />
          )
        }
        reactions={
          <MessageReactions
            {...reactions}
            partnerName={partner.username}
            disabled={!canWrite}
            onReact={(emoji) => react(message, emoji)}
          />
        }
      />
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
        <UserAvatar user={partner} online={isOnline && canWrite} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold leading-tight">
            {partner.username}
          </h1>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {blocked
              ? "Blocked"
              : !isContact
                ? "Not a contact"
                : partnerTyping
                  ? "Typing..."
                  : isOnline
                    ? "Online"
                    : "Offline"}
          </p>
        </div>
        <div className="flex shrink-0 sm:gap-1">
          {canWrite && (
            <>
              <IconButton
                label="Voice call"
                onClick={startVoiceCall}
                disabled={!isConnected}
                className="text-muted-foreground"
              >
                <Phone />
              </IconButton>
              <IconButton
                label="Video call"
                onClick={startVideoCall}
                disabled={!isConnected}
                className="text-muted-foreground"
              >
                <Video />
              </IconButton>
            </>
          )}
          <PersonMenu
            person={partner}
            isContact={canWrite}
            onChoose={openPersonDialog}
          />
        </div>
      </header>

      <MessageList
        key={listKey}
        ref={listRef}
        messages={messages}
        lastSaved={savedMessages[savedMessages.length - 1]}
        ownId={currentUser?.id}
        isLoading={isLoadingHistory}
        hasOlder={hasOlder}
        isLoadingOlder={isLoadingOlder}
        onLoadOlder={loadOlderMessages}
        emptyText={canWrite ? `Say hello to ${partner.username}.` : undefined}
        renderMessage={renderMessage}
      />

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
      ) : !isContact ? (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <p
            role="status"
            className="min-w-0 break-words text-sm text-muted-foreground"
          >
            {contactStep.text}
          </p>
          {/* The same button throughout, so that it keeps the focus */}
          <Button
            ref={barButtonRef}
            variant="outline"
            aria-disabled={contacts.isSaving}
            onClick={() => {
              if (contacts.isSaving) return;
              isAcceptingRef.current = true;
              contactStep.run(partner);
            }}
          >
            {contactStep.label}
          </Button>
        </div>
      ) : (
        <MessageComposer
          key={chatUser.id} // An open photo must not go to someone else
          ref={inputRef}
          onCloseAutoFocus={focusInput}
          label={isEditing ? "Edit message" : `Message ${partner.username}`}
          value={newMessage}
          onChange={handleInputChange}
          onSubmit={sendMessage}
          onSend={sendNew}
          isEditing={isEditing}
          target={
            target &&
            targetMessage && {
              quote: toQuote(targetMessage),
              title: isEditing
                ? "Edit message"
                : `Reply to ${isOwn(targetMessage) ? "yourself" : partner.username}`,
              onCancel: leaveTarget,
            }
          }
        />
      )}

      {personDialogs}
      <DeleteMessageDialog
        message={deleting}
        isOwn={!!deleting && isOwn(deleting)}
        partnerName={partner.username}
        onClose={() => setDeleting(null)}
        onDeletedForEveryone={handleChanged}
        onDeletedForMe={removeMessage}
        onCloseAutoFocus={focusInput} // The message's menu may be gone
      />
      <ReactionPicker
        isOpen={!!reactingTo}
        onClose={() => setReactingTo(null)}
        onSelect={(emoji) => reactingTo && react(reactingTo, emoji)}
        onCloseAutoFocus={focusInput}
      />
    </>
  );
};

export default Chat;
