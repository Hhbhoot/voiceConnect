import { useEffect, useRef, useState } from "react";
import {
  MessageSquare,
  Phone,
  RotateCw,
  UserPlus,
  Users,
  Video,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import AddContactDialog from "@/components/AddContactDialog";
import ContactRequests from "@/components/ContactRequests";
import EmptyState from "@/components/EmptyState";
import IconButton from "@/components/IconButton";
import InstallPrompt from "@/components/InstallPrompt";
import ListSkeleton from "@/components/ListSkeleton";
import NotificationPrompt from "@/components/NotificationPrompt";
import PageHeader from "@/components/PageHeader";
import { PersonMenu, usePersonDialogs } from "@/components/PersonMenu";
import SearchInput from "@/components/SearchInput";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { useBlocks } from "@/contexts/BlockContext";
import { useContacts } from "@/contexts/ContactContext";
import { useSocket } from "@/contexts/SocketContext";
import { cardGrid } from "@/lib/card-grid";
import { cn } from "@/lib/utils";
import { formatShort } from "@/lib/format";
import { authService, type User } from "@/services/auth";
import { chatState } from "@/services/chat";

const Dashboard = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [isAdding, setIsAdding] = useState(false);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const { socket, isConnected } = useSocket();
  const { isBlocked } = useBlocks();
  const { version } = useContacts();
  const navigate = useNavigate();

  // The menu button of the person who was just removed or blocked
  const menuButtonRef = useRef<HTMLElement | null>(null);
  const { open: openPersonDialog, dialogs: personDialogs } = usePersonDialogs({
    hasChat: true,
    onClosed: (button) => {
      menuButtonRef.current = button;
      (button.isConnected ? button : addButtonRef.current)?.focus();
    },
  });

  // Only the answer to the newest request counts
  const lastRequestRef = useRef(0);

  const loadUsers = async () => {
    const request = ++lastRequestRef.current;
    try {
      const ownId = authService.getCurrentUser()?.id;
      const everyone = await authService.getUsers();
      if (request !== lastRequestRef.current) return;
      setUsers(everyone.filter((user) => user.id !== ownId));
      setStatus("ready");
    } catch (error) {
      if (request !== lastRequestRef.current) return;
      console.error("Error loading contacts:", error);
      // Keep showing contacts that were loaded before
      setStatus((prev) => (prev === "ready" ? prev : "error"));
    }
  };

  // Also after reconnecting, as changes may have been missed
  useEffect(() => {
    loadUsers();
  }, [isConnected, version]);

  useEffect(() => {
    if (!socket) return;

    const update = (id: string, changes: Partial<User>) =>
      setUsers((prev) =>
        prev.map((user) => (user.id === id ? { ...user, ...changes } : user)),
      );
    const handleOnline = (user: User) => update(user.id, { isOnline: true });
    // lastSeen is null if the server does not tell when that was
    const handleOffline = (data: { id: string; lastSeen?: null }) =>
      update(data.id, {
        isOnline: false,
        lastSeen: data.lastSeen === null ? undefined : new Date().toISOString(),
      });

    const handleProfile = ({ id, username, avatar }: User) =>
      update(id, { username, avatar });

    socket.on("user-online", handleOnline);
    socket.on("user-offline", handleOffline);
    socket.on("user-updated", handleProfile);
    socket.on("blocks-changed", loadUsers);
    socket.on("contacts-changed", loadUsers);
    return () => {
      socket.off("user-updated", handleProfile);
      socket.off("user-online", handleOnline);
      socket.off("user-offline", handleOffline);
      socket.off("blocks-changed", loadUsers);
      socket.off("contacts-changed", loadUsers);
    };
  }, [socket]);

  // They disappear from the list a moment later. Continue from there instead of
  // the top of the page, unless the user has moved on.
  useEffect(() => {
    const button = menuButtonRef.current;
    if (!button || button.isConnected) return;
    menuButtonRef.current = null;
    if (document.activeElement === document.body) addButtonRef.current?.focus();
  }, [users, isBlocked]);

  const openChat = (user: User) =>
    navigate("/chat", { state: chatState(user) });
  const call = (user: User, isVideoCall: boolean) =>
    navigate("/call", {
      state: { targetUser: user, isIncoming: false, isVideoCall },
    });

  const contacts = users.filter((user) => !isBlocked(user.id));
  const query = searchQuery.trim().toLowerCase();
  const matches = contacts
    .filter((user) => user.username.toLowerCase().includes(query))
    .sort((a, b) => a.username.localeCompare(b.username));
  const groups = [
    { title: "Online", users: matches.filter((user) => user.isOnline) },
    { title: "Offline", users: matches.filter((user) => !user.isOnline) },
  ].filter((group) => group.users.length > 0);

  const renderUser = (user: User) => (
    <li
      key={user.id}
      className={cn(
        cardGrid.item,
        "flex items-center gap-1 pr-1 transition-colors hover:bg-accent/70 sm:pr-2",
      )}
    >
      <button
        type="button"
        onClick={() => openChat(user)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <UserAvatar user={user} online={user.isOnline} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{user.username}</span>
          <span className="block truncate text-sm text-muted-foreground">
            {user.isOnline
              ? "Online"
              : user.lastSeen
                ? `Last seen ${formatShort(user.lastSeen)}`
                : "Offline"}
          </span>
        </span>
      </button>
      <IconButton
        label={`Message ${user.username}`}
        onClick={() => openChat(user)}
        className="hidden text-muted-foreground sm:inline-flex"
      >
        <MessageSquare />
      </IconButton>
      <IconButton
        label={`Call ${user.username}`}
        onClick={() => call(user, false)}
        disabled={!isConnected}
        className="text-muted-foreground"
      >
        <Phone />
      </IconButton>
      <IconButton
        label={`Video call ${user.username}`}
        onClick={() => call(user, true)}
        disabled={!isConnected}
        className="hidden text-muted-foreground min-[360px]:inline-flex"
      >
        <Video />
      </IconButton>
      <PersonMenu person={user} isContact onChoose={openPersonDialog} />
    </li>
  );

  return (
    <>
      <PageHeader
        title="Contacts"
        description={
          status === "ready" && contacts.length > 0
            ? `${contacts.filter((user) => user.isOnline).length} of ${contacts.length} online`
            : undefined
        }
      >
        <Button
          ref={addButtonRef}
          size="sm"
          className="shrink-0"
          onClick={() => setIsAdding(true)}
        >
          <UserPlus />
          Add contact
        </Button>
      </PageHeader>
      <AddContactDialog
        isOpen={isAdding}
        onOpenChange={setIsAdding}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          addButtonRef.current?.focus();
        }}
      />
      {personDialogs}
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[100rem] px-4 py-6 sm:px-6">
          <NotificationPrompt fallback={<InstallPrompt />} />
          <div className="lg:max-w-md">
            <SearchInput
              label="Search contacts"
              value={searchQuery}
              onChange={setSearchQuery}
            />
          </div>
          <ContactRequests />

          {status === "loading" && (
            <div className="mt-6 rounded-lg border bg-card">
              <ListSkeleton />
            </div>
          )}
          {status === "error" && (
            <EmptyState
              icon={Users}
              title="Contacts could not be loaded"
              description="Check your connection and try again."
            >
              <Button variant="outline" onClick={loadUsers}>
                <RotateCw />
                Try again
              </Button>
            </EmptyState>
          )}
          {status === "ready" && groups.length === 0 && (
            <EmptyState
              icon={Users}
              title={query ? "No matches" : "No contacts yet"}
              description={
                query
                  ? `None of your contacts is called "${searchQuery.trim()}".`
                  : "Search for someone by their username and send them a request."
              }
            >
              <Button variant="outline" onClick={() => setIsAdding(true)}>
                <UserPlus />
                Add contact
              </Button>
            </EmptyState>
          )}
          {groups.map((group) => (
            <section key={group.title} className="mt-6">
              <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">
                {group.title}
              </h2>
              <ul className={cardGrid.list}>{group.users.map(renderUser)}</ul>
            </section>
          ))}
        </div>
      </div>
    </>
  );
};

export default Dashboard;
