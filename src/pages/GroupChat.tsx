import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, Info, Search, Users } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import DeleteMessageDialog from "@/components/DeleteMessageDialog";
import EmptyState from "@/components/EmptyState";
import GroupAvatar from "@/components/GroupAvatar";
import GroupInfoDialog from "@/components/GroupInfoDialog";
import IconButton from "@/components/IconButton";
import MessageComposer, {
  type MessageDraft,
} from "@/components/MessageComposer";
import MessageInfoDialog from "@/components/MessageInfoDialog";
import MessageList, { type MessageListHandle } from "@/components/MessageList";
import MessageMenu from "@/components/MessageMenu";
import MessageQuote from "@/components/MessageQuote";
import MessageReactions from "@/components/MessageReactions";
import MessageRow from "@/components/MessageRow";
import MessageSearchDialog from "@/components/MessageSearchDialog";
import MutedIcon from "@/components/MutedIcon";
import ReactionPicker from "@/components/ReactionPicker";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useGroups, useOpenGroupId } from "@/contexts/GroupContext";
import { useMutes } from "@/contexts/MuteContext";
import { useSocket } from "@/contexts/SocketContext";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useJumpToMessage } from "@/hooks/use-jump-to-message";
import { useMessageActions } from "@/hooks/use-message-actions";
import { useOutbox } from "@/hooks/use-outbox";
import { getDraft, setDraft } from "@/lib/drafts";
import { listMembers } from "@/lib/groups";
import {
  PAGE_SIZE,
  applyChange,
  applyLatestPage,
  applyReaction,
  fromGroup,
  mergeMessages,
  refreshPage,
  toQuote,
  withUnsent,
  withoutMessage,
  withoutPerson,
  type Message,
  type ReactionEvent,
} from "@/lib/messages";
import { createId } from "@/lib/utils";
import {
  groupMessageService,
  groupService,
  type Group,
} from "@/services/groups";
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
  const navigate = useNavigate();
  const { drop } = useGroups();
  const { isMuted } = useMutes();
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
  const [isSearching, setIsSearching] = useState(false);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<MessageListHandle>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const infoButtonRef = useRef<HTMLButtonElement>(null);
  const isOpenRef = useRef(true);
  const [deleting, setDeleting] = useState<Message | null>(null);
  const [reactingTo, setReactingTo] = useState<Message | null>(null);
  const [infoId, setInfoId] = useState<string | null>(null);
  const service = useMemo(() => groupMessageService(group.id), [group.id]);
  const lastSaved = savedMessages[savedMessages.length - 1];

  useEffect(() => {
    isOpenRef.current = true;
    if (state?.isNew) inputRef.current?.focus();
    return () => {
      isOpenRef.current = false;
    };
  }, []);

  const handleChanged = (message: Message) => {
    if (message.groupId !== group.id) return;
    setMessages((prev) => applyChange(prev, message));
    actions.noteChanged(message);
  };

  const removeMessage = (messageId: string) => {
    setMessages((prev) => withoutMessage(prev, messageId));
    actions.noteRemoved(messageId);
  };

  const actions = useMessageActions({
    chatId: group.id,
    ownId: currentUser?.id,
    messages: savedMessages,
    canWrite: true,
    text: newMessage,
    setText: setNewMessage,
    inputRef,
    service,
    onChanged: handleChanged,
  });
  const { isEditing } = actions;

  useEffect(() => {
    setDraft(group.id, actions.getDraftText());
  }, [newMessage, isEditing]);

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

  // False if it failed
  const loadOlder = async (limit = PAGE_SIZE) => {
    const [oldest] = savedMessages;
    if (isLoadingOlderRef.current || !oldest) return true;
    isLoadingOlderRef.current = true;
    setIsLoadingOlder(true);
    try {
      const older = await groupService.getMessages(group.id, limit, oldest.id);
      // They may have been loaded again meanwhile, and these would leave a gap
      const isStillOldest = ([first]: Message[]) => first?.id === oldest.id;
      if (!isOpenRef.current || !isStillOldest(messagesRef.current)) {
        return true;
      }
      if (older.length > 0) listRef.current?.keepPosition();
      setMessages((prev) =>
        isStillOldest(prev) ? mergeMessages(prev, older) : prev,
      );
      setHasOlder(older.length >= PAGE_SIZE);
      return true;
    } catch (error) {
      console.error("Error loading older messages:", error);
      toast({
        title: "Could not load older messages",
        description: "Please try again.",
        variant: "destructive",
      });
      return false;
    } finally {
      isLoadingOlderRef.current = false;
      setIsLoadingOlder(false);
    }
  };
  const { jumpTo, isJumping } = useJumpToMessage({
    messages: savedMessages,
    isLoaded: !isLoading && !hasFailed,
    hasOlder,
    isLoadingOlder,
    loadOlder,
    goToMessage: actions.goToMessage,
  });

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
    const handlePeople = ({ deletedUser }: { deletedUser?: string }) => {
      if (deletedUser) setMessages((prev) => withoutPerson(prev, deletedUser));
    };
    const handleMessageChanged = (data: Message & { groupId: string }) =>
      handleChanged(fromGroup(data));
    const handleRemoved = ({ messageId }: { messageId: string }) =>
      removeMessage(messageId);
    const handleReaction = (event: ReactionEvent) =>
      setMessages((prev) => applyReaction(prev, event));
    socket?.on("group-message", handleMessage);
    socket?.on("group-message-changed", handleMessageChanged);
    socket?.on("group-message-removed", handleRemoved);
    socket?.on("group-message-reaction", handleReaction);
    socket?.on("groups-changed", handlePeople);
    return () => {
      stopListening();
      socket?.off("group-message", handleMessage);
      socket?.off("group-message-changed", handleMessageChanged);
      socket?.off("group-message-removed", handleRemoved);
      socket?.off("group-message-reaction", handleReaction);
      socket?.off("groups-changed", handlePeople);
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
      replyTo: actions.takeReply(),
      ...message,
    });
  };

  const sendText = () => {
    const content = newMessage.trim();
    if (isEditing) {
      actions.saveEdit(content);
      return;
    }
    send({ content, type: "text" });
    setNewMessage("");
  };

  const focusInput = (event: Event) => {
    event.preventDefault();
    inputRef.current?.focus();
  };

  const leave = () => {
    // Not if the user has opened something else meanwhile
    const { pathname, search } = window.location;
    const openId = new URLSearchParams(search).get("id");
    if (pathname === "/group" && openId === group.id) {
      navigate("/messages", { replace: true });
    }
    drop(group.id);
  };

  // People who left are not among the members
  const nameOf = (userId?: string, name = "someone who left") =>
    userId === currentUser?.id
      ? "You"
      : (group.members.find((m) => m.id === userId)?.username ?? name);

  const renderMessage = (message: Message, index: number) => {
    const isOwn = message.senderId === currentUser?.id;
    const reactions = actions.reactionsOf(message);
    const { replyTo } = message;
    const quote = replyTo && actions.currentQuote(replyTo);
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
        isHighlighted={message.id === actions.highlightedId}
        onButtonGone={() => inputRef.current?.focus()}
        menu={
          <MessageMenu
            message={message}
            isOwn={isOwn}
            canWrite
            ownReaction={reactions.find((r) => r.isOwn)?.emoji}
            onReact={(emoji) => actions.react(message, emoji)}
            onMoreReactions={() => setReactingTo(message)}
            onReply={() => actions.startReply(message)}
            onInfo={
              isOwn || reactions.length > 0
                ? () => setInfoId(message.id)
                : undefined
            }
            onEdit={() => actions.startEdit(message)}
            onDelete={() => setDeleting(message)}
          />
        }
        quote={
          quote && (
            <MessageQuote
              quote={quote}
              title={
                <>
                  <span className="sr-only">Reply to </span>
                  {nameOf(quote.senderId, quote.senderName)}
                </>
              }
              isInBubble={isOwn}
              onClick={
                savedMessages.some((m) => m.id === quote.id)
                  ? () => actions.goToMessage(quote.id)
                  : undefined
              }
            />
          )
        }
        reactions={
          <MessageReactions
            reactions={reactions}
            nameOf={(userId) => nameOf(userId)}
            isOnRight={isOwn}
            onReact={(emoji) => actions.react(message, emoji)}
          />
        }
      />
    );
  };

  return (
    <>
      <header className="flex h-16 shrink-0 items-center gap-2 border-b bg-card px-2 sm:gap-3 sm:px-4">
        <BackButton />
        <span className="shrink-0 tight:hidden">
          <GroupAvatar group={group} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h1 className="truncate font-semibold leading-tight">
              {group.name}
            </h1>
            {isMuted(group.id) && <MutedIcon />}
          </div>
          <p className="truncate text-sm text-muted-foreground">
            {listMembers(group, currentUser?.id)}
          </p>
        </div>
        <div className="flex shrink-0 text-muted-foreground sm:gap-1">
          <IconButton
            ref={searchButtonRef}
            label="Search messages"
            onClick={() => setIsSearching(true)}
          >
            <Search />
          </IconButton>
          <IconButton
            ref={infoButtonRef}
            label="Group members"
            onClick={() => setShowInfo(true)}
          >
            <Info />
          </IconButton>
        </div>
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
        onLoadOlder={() => loadOlder()}
        isJumping={isJumping}
        highlightedId={actions.highlightedId}
        emptyText="Write the first message to everyone in this group."
        renderMessage={renderMessage}
      />

      <MessageComposer
        ref={inputRef}
        label={isEditing ? "Edit message" : `Message ${group.name}`}
        value={newMessage}
        onChange={setNewMessage}
        onSubmit={sendText}
        onSend={send}
        isEditing={isEditing}
        target={
          actions.target && {
            quote: toQuote(actions.target),
            title: isEditing
              ? "Edit message"
              : `Reply to ${
                  actions.target.senderId === currentUser?.id
                    ? "yourself"
                    : nameOf(actions.target.senderId, actions.target.senderName)
                }`,
            onCancel: actions.leaveTarget,
          }
        }
      />

      <MessageSearchDialog
        chatName={group.name}
        place={{ groupId: group.id }}
        nameOf={(m) => nameOf(m.senderId, m.senderName)}
        isOpen={isSearching}
        onClose={() => setIsSearching(false)}
        onChoose={jumpTo}
        onFocusBack={() => searchButtonRef.current?.focus()}
      />
      <GroupInfoDialog
        group={group}
        isOpen={showInfo}
        onOpenChange={setShowInfo}
        onLeft={leave}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          infoButtonRef.current?.focus();
        }}
      />
      <DeleteMessageDialog
        message={deleting}
        isOwn={deleting?.senderId === currentUser?.id}
        service={service}
        onClose={() => setDeleting(null)}
        onDeletedForEveryone={handleChanged}
        onDeletedForMe={removeMessage}
        onCloseAutoFocus={focusInput} // The message's menu may be gone
      />
      <ReactionPicker
        isOpen={!!reactingTo}
        onClose={() => setReactingTo(null)}
        onSelect={(emoji) => reactingTo && actions.react(reactingTo, emoji)}
        onCloseAutoFocus={focusInput}
      />
      <MessageInfoDialog
        message={
          savedMessages.find((m) => m.id === infoId && !m.isDeleted) ?? null
        }
        group={group}
        ownId={currentUser?.id}
        onClose={() => setInfoId(null)}
        onCloseAutoFocus={focusInput}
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
