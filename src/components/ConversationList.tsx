import { useEffect, useRef, useState } from "react";
import {
  Image as ImageIcon,
  MessageSquare,
  Mic,
  RotateCw,
  SquarePen,
  UsersRound,
} from "lucide-react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import CreateGroupDialog from "@/components/CreateGroupDialog";
import EmptyState from "@/components/EmptyState";
import GroupAvatar from "@/components/GroupAvatar";
import IconButton from "@/components/IconButton";
import ListSkeleton from "@/components/ListSkeleton";
import MessageResults, { SearchStatus } from "@/components/MessageResults";
import MessageTicks from "@/components/MessageTicks";
import MutedIcon from "@/components/MutedIcon";
import PageHeader from "@/components/PageHeader";
import SearchInput from "@/components/SearchInput";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { useBlocks } from "@/contexts/BlockContext";
import { useGroups } from "@/contexts/GroupContext";
import { useMutes } from "@/contexts/MuteContext";
import { useSocket } from "@/contexts/SocketContext";
import { useLoadConversations } from "@/hooks/use-load-conversations";
import { useMessageSearch } from "@/hooks/use-message-search";
import { useOutbox } from "@/hooks/use-outbox";
import { formatShort } from "@/lib/format";
import { lastActivity } from "@/lib/groups";
import {
  furthest,
  type Message,
  type MessageStatus,
  type ReceiptEvent,
} from "@/lib/messages";
import type { OutboxMessage } from "@/lib/outbox";
import { withReceipts } from "@/lib/receipts";
import { MAX_QUERY_LENGTH } from "@/lib/search";
import { cn } from "@/lib/utils";
import { authService } from "@/services/auth";
import { chatState, type Conversation } from "@/services/chat";
import type { Group } from "@/services/groups";
import { outbox } from "@/services/outbox";
import type { FoundMessage } from "@/services/search";

// The latest message of a chat or group
interface PreviewMessage {
  type: string;
  content: string;
  status?: MessageStatus;
  delivery?: Message["delivery"];
  isDeleted?: boolean;
}

interface PreviewProps {
  message: PreviewMessage;
  isOwn: boolean;
  author?: string; // Only in groups
}

const Preview = ({ message, isOwn, author }: PreviewProps) => {
  const { type, content, status, delivery, isDeleted } = message;
  if (isDeleted)
    return <span className="truncate italic">Message deleted</span>;
  const name = isOwn ? "You" : author;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1">
      {isOwn && <MessageTicks status={status} delivery={delivery} />}
      {name && <span className="max-w-[45%] shrink-0 truncate">{name}:</span>}
      {type === "image" && <ImageIcon className="h-3.5 w-3.5 shrink-0" />}
      {type === "voice" && <Mic className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate">
        {type === "image"
          ? "Photo"
          : type === "voice"
            ? "Voice message"
            : content}
      </span>
    </span>
  );
};

const timeOf = (conversation: Conversation) =>
  new Date(conversation.lastMessage.createdAt).getTime();

// Messages that are not sent yet come last in a chat, so they are its latest
// message here too. One that failed goes before those that wait, as
// it needs the user, but does not hide newer messages of the other person.
const withUnsent = (
  conversations: Conversation[],
  unsent: OutboxMessage[],
): Conversation[] => {
  const result = new Map(conversations.map((c) => [c._id, c]));
  for (const message of unsent) {
    if (message.groupId) continue;
    const { recipient } = message;
    const current = result.get(recipient.id);
    if (
      current?.lastMessage.delivery === "failed" &&
      message.delivery !== "failed"
    ) {
      continue;
    }
    const hasNews =
      message.delivery === "failed" &&
      current &&
      !current.lastMessage.delivery &&
      timeOf(current) > new Date(message.timestamp).getTime();
    if (hasNews) continue;
    result.set(recipient.id, {
      _id: recipient.id,
      user: current?.user ?? {
        ...recipient,
        _id: recipient.id,
        isOnline: false,
      },
      unreadCount: current?.unreadCount ?? 0,
      lastMessage: {
        _id: message.id,
        delivery: message.delivery,
        content: message.content,
        createdAt: message.timestamp,
        sender: message.senderId,
        type: message.type,
      },
    });
  }
  return [...result.values()].sort((a, b) => timeOf(b) - timeOf(a));
};

// The same for groups
const withUnsentInGroups = (
  groups: Group[],
  unsent: OutboxMessage[],
): Group[] =>
  groups.map((group) => {
    const waiting = unsent.filter((m) => m.groupId === group.id);
    const failed = waiting.filter(
      (m) =>
        m.delivery === "failed" &&
        new Date(m.timestamp) >= new Date(lastActivity(group)),
    );
    const sending = waiting.filter((m) => m.delivery === "sending");
    const latest = failed.pop() ?? sending.pop();
    return latest ? { ...group, lastMessage: latest } : group;
  });

interface EntryProps {
  name: string;
  avatar: React.ReactNode;
  time: string;
  isActive: boolean;
  unreadCount: number;
  isMuted: boolean;
  note?: string;
  onOpen: () => void;
  children: React.ReactNode; // The latest message
}

const Entry = ({
  name,
  avatar,
  time,
  isActive,
  unreadCount,
  isMuted,
  note,
  onOpen,
  children,
}: EntryProps) => {
  const isUnread = unreadCount > 0;
  return (
    <li>
      <button
        type="button"
        aria-current={isActive ? "true" : undefined}
        onClick={onOpen}
        className={cn(
          "flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          isActive ? "bg-primary/10" : "hover:bg-accent",
        )}
      >
        {avatar}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-x-2 tight:flex-wrap">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={cn(
                  "truncate",
                  isUnread ? "font-bold" : "font-semibold",
                )}
              >
                {name}
              </span>
              {isMuted && <MutedIcon />}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {formatShort(time)}
            </span>
          </span>
          <span
            className={cn(
              "mt-0.5 flex items-center justify-between gap-2 text-sm",
              isUnread ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {children}
            {note && (
              <span className="shrink-0 text-xs font-medium">{note}</span>
            )}
            {isUnread && (
              <span
                className={cn(
                  "min-w-5 shrink-0 rounded-full px-1.5 text-center text-xs font-medium leading-5",
                  isMuted
                    ? "bg-muted-foreground text-card"
                    : "bg-primary text-primary-foreground",
                )}
              >
                {unreadCount > 99 ? "99+" : unreadCount}
                <span className="sr-only"> unread</span>
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
};

const HEADING = "px-5 pb-1 pt-2 text-sm font-semibold text-muted-foreground";

interface ConversationListProps {
  activeUserId?: string;
  activeGroupId?: string;
}

const ConversationList = ({
  activeUserId,
  activeGroupId,
}: ConversationListProps) => {
  const navigate = useNavigate();
  const { socket, isConnected } = useSocket();
  const { isBlocked } = useBlocks();
  const { isMuted } = useMutes();
  const loadConversations = useLoadConversations();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const {
    groups,
    isLoaded: hasGroups,
    hasFailed: haveGroupsFailed,
    reload: reloadGroups,
  } = useGroups();
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const newGroupRef = useRef<HTMLButtonElement>(null);
  const retryGroups = async () => {
    // The button that was pressed is gone then
    if (await reloadGroups()) newGroupRef.current?.focus();
  };
  const [searchQuery, setSearchQuery] = useState("");
  const search = useMessageSearch(searchQuery);
  const unsent = useOutbox();
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  // Only the answer to the newest request counts
  const lastRequestRef = useRef(0);

  const load = async () => {
    const request = ++lastRequestRef.current;
    try {
      const loaded = await loadConversations();
      if (request !== lastRequestRef.current) return;
      setConversations(loaded);
      setStatus("ready");
    } catch (error) {
      if (request !== lastRequestRef.current) return;
      console.error("Error loading conversations:", error);
      setStatus((prev) => (prev === "ready" ? prev : "error"));
    }
  };

  // Also after reconnecting, as messages may have been missed
  useEffect(() => {
    load();
  }, [isConnected]);

  useEffect(() => {
    if (!socket) return;

    const handleMessage = (message: Message) => {
      const isOwn = message.senderId === authService.getCurrentUser()?.id;
      const partnerId = isOwn ? message.recipientId : message.senderId;
      const current = conversationsRef.current.find((c) => c._id === partnerId);
      if (!current) {
        load(); // First message with this person
        return;
      }
      const updated: Conversation = {
        ...current,
        lastMessage: withReceipts(
          {
            _id: message.id,
            status: message.status,
            content: message.content,
            createdAt: message.timestamp,
            sender: message.senderId,
            type: message.type,
          },
          message.id,
        ),
        unreadCount: current.unreadCount + (isOwn ? 0 : 1),
      };
      setConversations((prev) => [
        updated,
        ...prev.filter((c) => c._id !== partnerId),
      ]);
    };

    // There is no "message" event if the server already had it
    const handleSent = (message: Message) => {
      if (message.groupId) return; // See GroupContext
      const last = conversationsRef.current.find(
        (c) => c._id === message.recipientId,
      )?.lastMessage;
      const isNewer =
        !last || new Date(message.timestamp) > new Date(last.createdAt);
      if (isNewer) flushSync(() => handleMessage(message));
    };

    const handleChanged = (message: Message) => {
      if (message.isDeleted) {
        load(); // It may have been unread
        return;
      }
      setConversations((prev) =>
        prev.map((c) =>
          c.lastMessage._id === message.id
            ? {
                ...c,
                lastMessage: { ...c.lastMessage, content: message.content },
              }
            : c,
        ),
      );
    };

    const setLastStatus = (receipt: ReceiptEvent, status: MessageStatus) =>
      setConversations((prev) =>
        prev.map((c) =>
          receipt.messageIds?.includes(c.lastMessage._id)
            ? {
                ...c,
                lastMessage: {
                  ...c.lastMessage,
                  status: furthest(c.lastMessage.status, status),
                },
              }
            : c,
        ),
      );
    const handleDelivered = (receipt: ReceiptEvent) =>
      setLastStatus(receipt, "delivered");

    const handleRead = (data: ReceiptEvent) => {
      if (data.userId !== authService.getCurrentUser()?.id) {
        setLastStatus(data, "read");
        return;
      }
      if (data.hasNewer) {
        load();
        return;
      }
      setConversations((prev) =>
        prev.map((c) =>
          c._id === data.conversationId ? { ...c, unreadCount: 0 } : c,
        ),
      );
    };

    const setOnline = (id: string, isOnline: boolean) =>
      setConversations((prev) =>
        prev.map((c) =>
          c._id === id ? { ...c, user: { ...c.user, isOnline } } : c,
        ),
      );
    const handleOnline = ({ id }: { id: string }) => setOnline(id, true);
    const handleOffline = ({ id }: { id: string }) => setOnline(id, false);

    const handleProfile = (data: {
      id: string;
      username: string;
      avatar: string;
    }) =>
      setConversations((prev) =>
        prev.map((c) =>
          c._id === data.id
            ? {
                ...c,
                user: {
                  ...c.user,
                  username: data.username,
                  avatar: data.avatar,
                },
              }
            : c,
        ),
      );

    const stopListening = outbox.onSent(handleSent);
    socket.on("message", handleMessage);
    socket.on("message-changed", handleChanged);
    socket.on("message-removed", load);
    socket.on("messages-delivered", handleDelivered);
    socket.on("messages-read", handleRead);
    socket.on("user-updated", handleProfile);
    socket.on("user-online", handleOnline);
    socket.on("user-offline", handleOffline);
    socket.on("blocks-changed", load);
    socket.on("contacts-changed", load);
    return () => {
      stopListening();
      socket.off("message", handleMessage);
      socket.off("message-changed", handleChanged);
      socket.off("message-removed", load);
      socket.off("messages-delivered", handleDelivered);
      socket.off("messages-read", handleRead);
      socket.off("user-updated", handleProfile);
      socket.off("user-online", handleOnline);
      socket.off("user-offline", handleOffline);
      socket.off("blocks-changed", load);
      socket.off("contacts-changed", load);
    };
  }, [socket]);

  const query = searchQuery.trim().toLowerCase();
  const isMatch = (name: string) => name.toLowerCase().includes(query);
  const ownId = authService.getCurrentUser()?.id;

  const chats = withUnsent(conversations, unsent)
    .filter((c) => isMatch(c.user.username))
    .map((conversation) => {
      const { _id, user, lastMessage, unreadCount } = conversation;
      const blocked = isBlocked(_id);
      return {
        time: lastMessage.createdAt,
        element: (
          <Entry
            key={_id}
            name={user.username}
            avatar={
              <UserAvatar user={user} online={user.isOnline && !blocked} />
            }
            time={lastMessage.createdAt}
            isActive={_id === activeUserId}
            unreadCount={blocked ? 0 : unreadCount}
            isMuted={isMuted(_id)}
            note={blocked ? "Blocked" : undefined}
            onOpen={() => navigate("/chat", { state: chatState(user) })}
          >
            <Preview
              message={lastMessage}
              isOwn={lastMessage.sender === ownId}
            />
          </Entry>
        ),
      };
    });
  const groupChats = withUnsentInGroups(groups, unsent)
    .filter((group) => isMatch(group.name))
    .map((group) => {
      const { id, name, lastMessage, unreadCount } = group;
      return {
        time: lastActivity(group),
        element: (
          <Entry
            key={id}
            name={name}
            avatar={<GroupAvatar group={group} />}
            time={lastActivity(group)}
            isActive={id === activeGroupId}
            unreadCount={unreadCount}
            isMuted={isMuted(id)}
            onOpen={() => navigate(`/group?id=${id}`)}
          >
            {lastMessage ? (
              <Preview
                message={lastMessage}
                isOwn={lastMessage.senderId === ownId}
                author={lastMessage.senderName}
              />
            ) : (
              <span className="truncate">
                {group.createdBy === ownId
                  ? "You created this group"
                  : "You were added to this group"}
              </span>
            )}
          </Entry>
        ),
      };
    });
  const entries = [...chats, ...groupChats].sort(
    (a, b) => new Date(b.time).getTime() - new Date(a.time).getTime(),
  );

  const describeFound = (message: FoundMessage) => {
    const { partner, groupId, senderId, senderName } = message;
    const own = senderId === ownId ? "You" : undefined;
    if (partner) {
      return {
        title: partner.username,
        avatar: <UserAvatar user={partner} />,
        author: own,
      };
    }
    const group = groups.find(({ id }) => id === groupId);
    return {
      title: group?.name ?? "Group",
      avatar: <GroupAvatar group={group ?? { name: "Group" }} />,
      author: own ?? senderName,
    };
  };
  const openFound = ({ id: messageId, partner, groupId }: FoundMessage) => {
    if (!partner) {
      navigate(`/group?id=${groupId}`, { state: { messageId } });
      return;
    }
    // Older chats are not in the list
    const user = conversations.find((c) => c._id === partner.id)?.user;
    if (user) navigate("/chat", { state: { ...chatState(user), messageId } });
    else navigate(`/chat?user=${partner.id}`, { state: { messageId } });
  };
  const isSearching = search.status !== "idle";
  const hasNoMessages =
    !isSearching || (search.status === "ready" && search.results.length === 0);

  // People do not wait for the groups
  const isReady = status === "ready";
  const isComplete = isReady && (hasGroups || haveGroupsFailed);

  return (
    <>
      <PageHeader title="Messages" className="border-b-0">
        <div className="flex shrink-0">
          <IconButton
            ref={newGroupRef}
            label="New group"
            onClick={() => setIsCreatingGroup(true)}
          >
            <UsersRound />
          </IconButton>
          <IconButton
            label="New message"
            onClick={() => navigate("/dashboard")}
          >
            <SquarePen />
          </IconButton>
        </div>
      </PageHeader>
      <div className="px-4 pb-3 sm:px-6 lg:px-4">
        <SearchInput
          label="Search messages"
          value={searchQuery}
          maxLength={MAX_QUERY_LENGTH}
          onChange={setSearchQuery}
        />
      </div>
      <SearchStatus search={search} />
      <div className="flex-1 overflow-y-auto">
        {(status === "loading" ||
          (isReady && !isComplete && entries.length === 0)) && <ListSkeleton />}
        {status === "error" && (
          <EmptyState
            icon={MessageSquare}
            title="Messages could not be loaded"
            description="Check your connection and try again."
          >
            <Button variant="outline" onClick={load}>
              <RotateCw />
              Try again
            </Button>
          </EmptyState>
        )}
        {isReady && !hasGroups && haveGroupsFailed && (
          <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground sm:mx-6 lg:mx-4">
            Groups could not be loaded.
            <Button variant="outline" size="sm" onClick={retryGroups}>
              Try again
            </Button>
          </div>
        )}
        {isComplete && entries.length === 0 && hasNoMessages && (
          <EmptyState
            icon={MessageSquare}
            title={query ? "No matches" : "No messages yet"}
            description={
              query ? undefined : "Choose a contact to start a conversation."
            }
          >
            {!query && (
              <Button variant="outline" onClick={() => navigate("/dashboard")}>
                View contacts
              </Button>
            )}
          </EmptyState>
        )}
        {isSearching && isReady && entries.length > 0 && (
          <h2 className={HEADING}>Chats</h2>
        )}
        <ul className="space-y-0.5 px-2 pb-2">
          {isReady && entries.map(({ element }) => element)}
        </ul>
        {!hasNoMessages && (
          <section aria-label="Messages" className="px-2 pb-2">
            <h2 className={cn(HEADING, "px-3")}>Messages</h2>
            <MessageResults
              search={search}
              describe={describeFound}
              onChoose={openFound}
            />
          </section>
        )}
      </div>
      <CreateGroupDialog
        isOpen={isCreatingGroup}
        onOpenChange={setIsCreatingGroup}
        onFocusBack={() => newGroupRef.current?.focus()}
      />
    </>
  );
};

export default ConversationList;
