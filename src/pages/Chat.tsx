import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  ArrowLeft,
  Send,
  Phone,
  MoreVertical,
  Smile,
  Paperclip,
  Mic,
  Video,
  Image as ImageIcon,
  MessageCircle,
} from "lucide-react";
import {
  MAX_MESSAGE_LENGTH,
  PAGE_SIZE,
  applyLatestPage,
  fromHistory,
  mergeMessages,
  type Message,
} from "@/lib/messages";
import { createId } from "@/lib/utils";
import { API_CONFIG } from "@/config/env";
import { authFetch, authService, type User } from "@/services/auth";
import { useSocket } from "@/contexts/SocketContext";
import { useToast } from "@/components/ui/use-toast";
import ImageUpload from "@/components/ImageUpload";
import ChatImage from "@/components/ChatImage";
import EmojiPicker from "@/components/EmojiPicker";
import VoiceRecorder from "@/components/VoiceRecorder";
import VoiceMessage from "@/components/VoiceMessage";
import { chatService } from "@/services/chat";

// How long to wait for the server before a message counts as not sent
const SEND_TIMEOUT = 10000;

// An error whose message can be shown to the user
class DeliveryError extends Error {}

const Chat = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { socket, isConnected } = useSocket();

  // Get chat partner from navigation state
  const { chatUser } = (location.state as { chatUser: User }) || {};

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [isOnline, setIsOnline] = useState(chatUser?.isOnline ?? false);
  const [showImageUpload, setShowImageUpload] = useState(false);
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [hasOlder, setHasOlder] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [hasUnseen, setHasUnseen] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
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

  // Links such as /chat?user=<id>, used by notifications
  const openRequestedChat = async () => {
    const userId = new URLSearchParams(location.search).get("user");
    try {
      const users = userId ? await authService.getUsers() : [];
      const user = users.find((u) => u.id === userId);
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

        // Mark messages as read when entering chat
        socket.emit("mark-messages-read", {
          senderId: chatUser.id,
          recipientId: currentUser.id,
        });

        // Also call the API for persistence
        chatService
          .markAsRead(chatUser.id)
          .catch((err) => console.error("Failed to mark as read:", err));

        chatRoomJoinedRef.current = true;
      }

      // Socket event listeners for chat
      socket.on("message", handleNewMessage);
      socket.on("chat-history", handleChatHistory);
      socket.on("typing", handleTyping);
      socket.on("stop-typing", handleStopTyping);
      socket.on("user-online", handleUserOnline);
      socket.on("user-offline", handleUserOffline);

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
        socket.off("typing", handleTyping);
        socket.off("stop-typing", handleStopTyping);
        socket.off("user-online", handleUserOnline);
        socket.off("user-offline", handleUserOffline);
        listenersSetupRef.current = false;
        chatRoomJoinedRef.current = false;
      };
    }
  }, [socket, isConnected, currentUser, chatUser]);

  const getViewport = () =>
    messagesEndRef.current?.closest<HTMLElement>(
      "[data-radix-scroll-area-viewport]",
    );

  const scrollToBottom = () => {
    const viewport = getViewport();
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
    isNearBottomRef.current = true;
    setHasUnseen(false);
  };

  useLayoutEffect(() => {
    if (isLoadingHistory) return;

    // Older messages were added above: keep what the user is reading in place
    const viewport = getViewport();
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
    const viewport = event.target as HTMLElement;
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
        title: "Error loading history",
        description: "Failed to load chat history. Please refresh the page.",
        variant: "destructive",
      });
    } finally {
      setIsLoadingHistory(false);
    }
  };

  // The newest messages: on opening the chat and after every reconnect
  const handleChatHistory = (history: any[]) => {
    const latest = history.map(fromHistory).filter(isInThisChat);
    if (latest.length !== history.length) return; // Reply for a previous chat
    setMessages((prev) => applyLatestPage(prev, latest));
    setHasOlder(latest.length >= PAGE_SIZE);
    setIsLoadingHistory(false);
  };

  const loadOlderMessages = async () => {
    const oldest = messages.find((m) => !m.delivery);
    if (isLoadingOlderRef.current || !oldest || !currentUser) return;

    const partnerId = chatUser.id;
    isLoadingOlderRef.current = true;
    setIsLoadingOlder(true);
    try {
      const response = await authFetch(
        `${API_CONFIG.BASE_URL}/chat/${currentUser.id}/${partnerId}` +
          `?limit=${PAGE_SIZE}&before=${oldest.id}`,
      );
      if (!response.ok) throw new Error(`Status ${response.status}`);
      const older = (await response.json()).map(fromHistory);
      if (chatUserIdRef.current !== partnerId) return;

      const viewport = getViewport();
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

  const handleNewMessage = (message: Message) => {
    if (!isInThisChat(message)) return;
    setMessages((prev) => mergeMessages(prev, [message]));
  };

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
      setIsOnline(true);
    }
  };

  const handleUserOffline = (userData: { id: string }) => {
    if (userData.id === chatUser?.id) {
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

  const sendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const content = newMessage.trim();
    if (!content || !isConnected) return;

    sendNew({ content, type: "text" });
    setNewMessage("");
    stopTyping();
  };

  const sendImage = (imageUrl: string, publicId: string, caption?: string) => {
    sendNew({
      content: caption || "📸 Image",
      type: "image",
      imageUrl,
      publicId,
      caption,
    });
    setShowImageUpload(false);
  };

  const sendVoiceMessage = (recording: Blob, duration: number) => {
    sendNew({
      content: `🎵 Voice message (${Math.floor(duration / 60)}:${(duration % 60).toString().padStart(2, "0")})`,
      type: "voice",
      audioUrl: URL.createObjectURL(recording),
      upload: recording,
      duration,
    });
    setShowVoiceRecorder(false);
  };

  const addEmoji = (emoji: string) => {
    setNewMessage((prev) => prev + emoji);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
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

  const formatTime = (timestamp: string) => {
    return new Date(timestamp).toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const formatDate = (timestamp: string) => {
    const date = new Date(timestamp);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return "Today";
    } else if (date.toDateString() === yesterday.toDateString()) {
      return "Yesterday";
    } else {
      return date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year:
          date.getFullYear() === today.getFullYear() ? undefined : "numeric",
      });
    }
  };

  // Group messages by date
  const groupedMessages = messages.reduce(
    (groups: { [key: string]: Message[] }, message) => {
      const date = new Date(message.timestamp).toDateString();
      if (!groups[date]) {
        groups[date] = [];
      }
      groups[date].push(message);
      return groups;
    },
    {},
  );

  if (!chatUser) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50 flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold mb-2">Opening chat...</h2>
          <Button onClick={() => navigate("/dashboard")}>
            Return to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50">
      {/* Chat Header */}
      <div className="bg-white/80 backdrop-blur-sm border-b border-gray-200">
        <div className="max-w-4xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate("/dashboard")}
              >
                <ArrowLeft className="w-4 h-4" />
              </Button>
              <div className="flex items-center space-x-3">
                <div className="relative">
                  <Avatar className="w-10 h-10">
                    <AvatarImage src={chatUser.avatar} />
                    <AvatarFallback>
                      {chatUser.username[0].toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div
                    className={`absolute -bottom-1 -right-1 w-3 h-3 rounded-full border-2 border-white ${
                      isOnline ? "bg-green-500" : "bg-gray-400"
                    }`}
                  />
                </div>
                <div>
                  <h2 className="font-semibold text-gray-900">
                    {chatUser.username}
                  </h2>
                  <p className="text-sm text-gray-500">
                    {!isConnected
                      ? "Connecting..."
                      : isOnline
                        ? "Online"
                        : "Offline"}
                    {partnerTyping && " • typing..."}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <Button
                variant="outline"
                size="sm"
                onClick={startVideoCall}
                disabled={!isConnected}
                title="Start video call"
              >
                <Video className="w-4 h-4 sm:mr-2" />
                <span className="hidden sm:inline">Video</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={startVoiceCall}
                disabled={!isConnected}
                title="Start voice call"
              >
                <Phone className="w-4 h-4 sm:mr-2" />
                <span className="hidden sm:inline">Call</span>
              </Button>
              <Button variant="ghost" size="sm">
                <MoreVertical className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Chat Messages */}
      <div className="max-w-4xl mx-auto px-2 sm:px-4 py-3 sm:py-6 h-[calc(100vh-80px)]">
        <Card className="border-0 shadow-lg bg-white/80 backdrop-blur-sm h-full flex flex-col">
          <CardContent className="relative flex-1 p-0 overflow-hidden">
            <ScrollArea
              className="h-full p-2 sm:p-4 [&>[data-radix-scroll-area-viewport]]:[overflow-anchor:none]"
              onScrollCapture={handleScroll}
            >
              {hasOlder && !isLoadingHistory && (
                <div className="flex justify-center mb-4">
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
              {isLoadingHistory ? (
                <div className="flex items-center justify-center h-full">
                  <div className="text-center">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600 mx-auto mb-4"></div>
                    <p className="text-gray-500">Loading chat history...</p>
                  </div>
                </div>
              ) : Object.keys(groupedMessages).length === 0 ? (
                <div className="flex items-center justify-center h-full">
                  <div className="text-center">
                    <MessageCircle className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                    <h3 className="text-lg font-medium text-gray-900 mb-2">
                      Start your conversation
                    </h3>
                    <p className="text-gray-500">
                      Send a message to begin chatting with {chatUser?.username}
                    </p>
                  </div>
                </div>
              ) : (
                Object.entries(groupedMessages).map(([date, dayMessages]) => (
                  <div key={date} className="mb-6">
                    {/* Date Separator */}
                    <div className="flex items-center justify-center mb-4">
                      <div className="bg-gray-100 rounded-full px-3 py-1">
                        <span className="text-xs text-gray-500 font-medium">
                          {formatDate(dayMessages[0].timestamp)}
                        </span>
                      </div>
                    </div>

                    {/* Messages for this date */}
                    {dayMessages.map((message) => (
                      <div
                        key={message.id}
                        className={`mb-4 flex flex-col ${
                          message.senderId === currentUser?.id
                            ? "items-end"
                            : "items-start"
                        }`}
                      >
                        {message.type === "image" ? (
                          // Image Message
                          <div
                            className={`${
                              message.senderId === currentUser?.id
                                ? "bg-gradient-to-r from-indigo-500 to-purple-600 text-white p-2 rounded-lg"
                                : ""
                            }`}
                          >
                            <ChatImage
                              imageUrl={message.imageUrl || message.content}
                              caption={message.caption}
                              timestamp={message.timestamp}
                              isOwn={message.senderId === currentUser?.id}
                            />
                          </div>
                        ) : message.type === "voice" ? (
                          // Voice Message
                          <VoiceMessage
                            audioUrl={message.audioUrl || message.content}
                            duration={message.duration || 0}
                            timestamp={message.timestamp}
                            isOwn={message.senderId === currentUser?.id}
                          />
                        ) : (
                          // Text Message
                          <div
                            className={`max-w-[85%] sm:max-w-md px-4 py-2 rounded-lg ${
                              message.senderId === currentUser?.id
                                ? "bg-gradient-to-r from-indigo-500 to-purple-600 text-white"
                                : "bg-gray-100 text-gray-900"
                            }`}
                          >
                            <p className="text-sm whitespace-pre-wrap break-words">
                              {message.content}
                            </p>
                            <p
                              className={`text-xs mt-1 ${
                                message.senderId === currentUser?.id
                                  ? "text-indigo-100"
                                  : "text-gray-500"
                              }`}
                            >
                              {formatTime(message.timestamp)}
                            </p>
                          </div>
                        )}
                        {message.delivery === "sending" && (
                          <p className="text-xs text-gray-400 mt-1">
                            Sending...
                          </p>
                        )}
                        {message.delivery === "failed" && (
                          <div
                            role="alert"
                            className="flex flex-wrap items-center justify-end gap-x-3 text-xs text-red-600 mt-1"
                          >
                            <span>Not sent. {message.error}</span>
                            <button
                              type="button"
                              className="font-semibold underline"
                              onClick={() => deliver(message)}
                            >
                              Retry
                            </button>
                            <button
                              type="button"
                              className="font-semibold underline"
                              onClick={() => discardUnsent(message.clientId!)}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ))
              )}

              {/* Typing Indicator */}
              {partnerTyping && (
                <div className="flex justify-start mb-4">
                  <div className="bg-gray-100 rounded-lg px-4 py-2">
                    <div className="flex space-x-1">
                      <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" />
                      <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce delay-75" />
                      <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce delay-150" />
                    </div>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </ScrollArea>
            {hasUnseen && (
              <Button
                size="sm"
                onClick={scrollToBottom}
                className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full shadow-lg"
              >
                New messages ↓
              </Button>
            )}
          </CardContent>

          {/* Message Input */}
          <div className="p-4 border-t border-gray-200">
            <form
              onSubmit={sendMessage}
              className="flex items-center space-x-2"
            >
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-gray-500"
                onClick={() => setShowImageUpload(true)}
                disabled={!isConnected}
                title="Send image"
              >
                <ImageIcon className="w-4 h-4" />
              </Button>
              <div className="flex-1 relative">
                <Input
                  value={newMessage}
                  onChange={handleInputChange}
                  placeholder={
                    isConnected ? "Type a message..." : "Connecting..."
                  }
                  className="pr-20"
                  maxLength={MAX_MESSAGE_LENGTH}
                  disabled={!isConnected}
                />
                <div className="absolute right-2 top-1/2 transform -translate-y-1/2 flex items-center space-x-1">
                  <EmojiPicker onEmojiSelect={addEmoji} />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-gray-500 h-6 w-6 p-0"
                    onClick={() => setShowVoiceRecorder(true)}
                    disabled={!isConnected}
                    title="Record voice message"
                  >
                    <Mic className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              <Button
                type="submit"
                disabled={!newMessage.trim() || !isConnected}
                className="bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700"
              >
                <Send className="w-4 h-4" />
              </Button>
            </form>
          </div>

          {/* Image Upload Modal */}
          <ImageUpload
            isOpen={showImageUpload}
            onClose={() => setShowImageUpload(false)}
            onImageSend={sendImage}
          />

          {/* Voice Recorder Modal */}
          <VoiceRecorder
            isOpen={showVoiceRecorder}
            onClose={() => setShowVoiceRecorder(false)}
            onVoiceSend={sendVoiceMessage}
          />
        </Card>
      </div>
    </div>
  );
};

export default Chat;
