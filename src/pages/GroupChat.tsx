import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, Info, Users } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import EmptyState from "@/components/EmptyState";
import GroupAvatar from "@/components/GroupAvatar";
import GroupInfoDialog from "@/components/GroupInfoDialog";
import IconButton from "@/components/IconButton";
import MessageComposer, {
  type MessageDraft,
} from "@/components/MessageComposer";
import MessageList, { type MessageListHandle } from "@/components/MessageList";
import MessageRow from "@/components/MessageRow";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useGroups, useOpenGroupId } from "@/contexts/GroupContext";
import { useSocket } from "@/contexts/SocketContext";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useOutbox } from "@/hooks/use-outbox";
import { getDraft, setDraft } from "@/lib/drafts";
import { listMembers } from "@/lib/groups";
import {
  PAGE_SIZE,
  applyLatestPage,
  fromGroup,
  mergeMessages,
  refreshPage,
  withUnsent,
  type Message,
} from "@/lib/messages";
import { createId } from "@/lib/utils";
import { groupService, type Group } from "@/services/groups";
import { outbox } from "@/services/outbox";

const REFRESH_PAGE_SIZE = 100; // The most the server sends at once

const BackButton = () => {
  const navigate = useNavigate();
  return (
    <IconButton
      label="Back to messages"
      onClick={() => navigate("/messages")}
      className="lg:hidden"
    >
      <ArrowLeft />
    </IconButton>
  );
};

const GroupConversation = ({ group }: { group: Group }) => {
  const { state } = useLocation();
  const { toast } = useToast();
  const { socket, isConnected } = useSocket();
  const currentUser = useCurrentUser();
  // As the server has them
  const [savedMessages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef(savedMessages);
  messagesRef.current = savedMessages;
  const unsentMessages = useOutbox();
  const messages = useMemo(
    () =>
      withUnsent(
        savedMessages,
        unsentMessages.filter((m) => m.groupId === group.id),
      ),
    [savedMessages, unsentMessages, group.id],
  );
  const [newMessage, setNewMessage] = useState(getDraft(group.id));
  const [isLoading, setIsLoading] = useState(true);
  const [hasFailed, setHasFailed] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const isLoadingOlderRef = useRef(false); // Scroll events outpace re-renders
  const [showInfo, setShowInfo] = useState(false);
  const listRef = useRef<MessageListHandle>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const infoButtonRef = useRef<HTMLButtonElement>(null);
  const isOpenRef = useRef(true);
  const lastSaved = savedMessages[savedMessages.length - 1];

  useEffect(() => {
    isOpenRef.current = true;
    if (state?.isNew) inputRef.current?.focus();
    return () => {
      isOpenRef.current = false;
    };
  }, []);

  const write = (text: string) => {
    setNewMessage(text);
    setDraft(group.id, text);
  };

  // The newest messages: on opening the group and after every reconnect
  const load = async () => {
    const before = messagesRef.current;
    setIsLoading(true);
    try {
      const latest = await groupService.getMessages(group.id, PAGE_SIZE);
      if (!isOpenRef.current) return;
      setMessages((prev) =>
        latest.length > 0
          ? applyLatestPage(prev, latest)
          : // All were erased, except those that arrived just now
            prev.filter((m) => !before.some(({ id }) => id === m.id)),
      );
      setHasOlder(latest.length >= PAGE_SIZE);
      setHasFailed(false);
      if (latest.length >= PAGE_SIZE) refreshOlder(latest[0]);
    } catch (error) {
      if (!isOpenRef.current) return;
      console.error("Error loading group messages:", error);
      setHasFailed(true);
    } finally {
      setIsLoading(false);
    }
  };

  // Messages above the newest page may have been erased, with the account of
  // their sender, while the connection was lost
  const refreshOlder = async (oldestLoaded: Message) => {
    const [oldestShown] = messagesRef.current;
    if (!oldestShown) return;
    try {
      let oldest = oldestLoaded;
      while (new Date(oldestShown.timestamp) < new Date(oldest.timestamp)) {
        const page = await groupService.getMessages(
          group.id,
          REFRESH_PAGE_SIZE,
          oldest.id,
        );
        if (!isOpenRef.current) return;
        const next = oldest;
        setMessages((prev) => refreshPage(prev, page, next));
        if (page.length === 0) return;
        oldest = page[0];
      }
    } catch (error) {
      console.error("Error refreshing older messages:", error);
    }
  };

  const wasLoadedRef = useRef(false);
  useEffect(() => {
    if (!isConnected && wasLoadedRef.current) return;
    wasLoadedRef.current = true;
    load();
  }, [isConnected]);

  const loadOlder = async () => {
    const [oldest] = savedMessages;
    if (isLoadingOlderRef.current || !oldest) return;
    isLoadingOlderRef.current = true;
    setIsLoadingOlder(true);
    try {
      const older = await groupService.getMessages(
        group.id,
        PAGE_SIZE,
        oldest.id,
      );
      if (!isOpenRef.current) return;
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

  useEffect(() => {
    const show = (message: Message) => {
      if (message.groupId !== group.id) return;
      setMessages((prev) => mergeMessages(prev, [message]));
    };
    // Confirmed by the server. Shown at once, before it leaves the outbox.
    const stopListening = outbox.onSent((m) => flushSync(() => show(m)));
    const handleMessage = (data: Message & { groupId: string }) =>
      show(fromGroup(data));
    // Everything this person wrote was erased with their account
    const handleChanged = ({ deletedUser }: { deletedUser?: string }) => {
      if (!deletedUser) return;
      setMessages((prev) => prev.filter((m) => m.senderId !== deletedUser));
    };
    socket?.on("group-message", handleMessage);
    socket?.on("groups-changed", handleChanged);
    return () => {
      stopListening();
      socket?.off("group-message", handleMessage);
      socket?.off("groups-changed", handleChanged);
    };
  }, [socket, group.id]);

  // What is shown has been read, once the user looks at this tab
  useEffect(() => {
    if (!socket || !isConnected || !lastSaved) return;
    const markAsRead = () => {
      if (document.visibilityState !== "visible") return;
      socket.emit("group-read", {
        groupId: group.id,
        messageId: lastSaved.id,
      });
    };
    markAsRead();
    document.addEventListener("visibilitychange", markAsRead);
    return () => document.removeEventListener("visibilitychange", markAsRead);
  }, [socket, isConnected, group.id, lastSaved?.id]);

  // Shown right away, and sent as soon as there is a connection
  const send = (message: MessageDraft) => {
    if (!currentUser) return;
    const clientId = createId();
    outbox.add({
      id: clientId,
      clientId,
      senderId: currentUser.id,
      senderName: currentUser.username,
      groupId: group.id,
      recipientId: group.id,
      recipient: { id: group.id, username: group.name, avatar: "" },
      timestamp: new Date().toISOString(),
      ...message,
    });
  };

  const sendText = () => {
    send({ content: newMessage.trim(), type: "text" });
    write("");
  };

  const renderMessage = (message: Message, index: number) => {
    const isOwn = message.senderId === currentUser?.id;
    return (
      <MessageRow
        key={message.clientId ?? message.id}
        message={message}
        previous={messages[index - 1]}
        next={messages[index + 1]}
        isOwn={isOwn}
        author={
          isOwn
            ? undefined
            : (group.members.find((m) => m.id === message.senderId) ?? {
                username: message.senderName,
                avatar: message.senderAvatar,
              })
        }
        onButtonGone={() => inputRef.current?.focus()}
      />
    );
  };

  return (
    <>
      <header className="flex h-16 shrink-0 items-center gap-2 border-b bg-card px-2 sm:gap-3 sm:px-4">
        <BackButton />
        <GroupAvatar name={group.name} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold leading-tight">{group.name}</h1>
          <p className="truncate text-sm text-muted-foreground">
            {listMembers(group, currentUser?.id)}
          </p>
        </div>
        <IconButton
          ref={infoButtonRef}
          label="Group members"
          onClick={() => setShowInfo(true)}
          className="shrink-0 text-muted-foreground"
        >
          <Info />
        </IconButton>
      </header>

      <MessageList
        ref={listRef}
        messages={messages}
        lastSaved={lastSaved}
        ownId={currentUser?.id}
        isLoading={isLoading}
        onRetry={hasFailed ? load : undefined}
        hasOlder={hasOlder}
        isLoadingOlder={isLoadingOlder}
        onLoadOlder={loadOlder}
        emptyText="Write the first message to everyone in this group."
        renderMessage={renderMessage}
      />

      <MessageComposer
        ref={inputRef}
        label={`Message ${group.name}`}
        value={newMessage}
        onChange={write}
        onSubmit={sendText}
        onSend={send}
      />

      <GroupInfoDialog
        group={group}
        isOpen={showInfo}
        onOpenChange={setShowInfo}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          infoButtonRef.current?.focus();
        }}
      />
    </>
  );
};

// A group from the address, such as /group?id=<id>, also used by notifications
const GroupChat = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const groupId = useOpenGroupId();
  const { groups, isLoaded, hasFailed, reload } = useGroups();
  const group = groups.find(({ id }) => id === groupId);

  // The list may be older than this group
  const isMissing = isLoaded && !group;
  const openGroupIdRef = useRef(groupId);
  openGroupIdRef.current = groupId;
  const check = async () => {
    const loaded = await reload();
    const isStillHere =
      window.location.pathname === "/group" &&
      openGroupIdRef.current === groupId;
    if (!loaded || !isStillHere) return;
    if (loaded.some(({ id }) => id === groupId)) return;
    toast({ title: "This group is not available" });
    navigate("/messages", { replace: true });
  };
  useEffect(() => {
    if (isMissing) check();
  }, [isMissing, groupId]);

  if (!group) {
    return (
      <>
        <header className="flex h-16 shrink-0 items-center border-b bg-card px-2 lg:hidden">
          <BackButton />
        </header>
        <div className="m-auto p-4">
          {hasFailed ? (
            <EmptyState
              icon={Users}
              title="This group could not be loaded"
              description="Check your connection and try again."
            >
              <Button variant="outline" onClick={check}>
                Try again
              </Button>
            </EmptyState>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              Opening group...
            </p>
          )}
        </div>
      </>
    );
  }
  return <GroupConversation key={group.id} group={group} />;
};

export default GroupChat;
