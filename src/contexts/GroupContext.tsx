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
import { useMutes } from "@/contexts/MuteContext";
import { useSocket } from "@/contexts/SocketContext";
import { setDraft, setDraftReply } from "@/lib/drafts";
import { addToGroup, changeInGroup, renameMember } from "@/lib/groups";
import { describeMessage, fromGroup, type Message } from "@/lib/messages";
import { authService } from "@/services/auth";
import type { Person } from "@/services/contacts";
import { groupService, type Group } from "@/services/groups";
import { notificationService } from "@/services/notifications";
import { outbox } from "@/services/outbox";

interface GroupContextType {
  groups: Group[];
  isLoaded: boolean;
  hasFailed: boolean; // The newest request did
  reload: () => Promise<Group[] | null>; // Null if it failed
  put: (group: Group) => void; // One the user just created
  update: (group: Group) => void; // One the user just changed
  drop: (groupId: string) => void; // One the user just left
  unreadCount: number; // In all groups that are not muted
}

interface GroupsChanged {
  added?: { id: string; name: string; by: string };
  removed?: { id: string; name: string; by: string };
  madeAdmin?: { id: string; name: string };
}

interface GroupRead {
  groupId: string;
  unreadCount: number;
}

const GroupContext = createContext<GroupContextType | undefined>(undefined);

export const useGroups = () => {
  const context = useContext(GroupContext);
  if (context === undefined) {
    throw new Error("useGroups must be used within a GroupProvider");
  }
  return context;
};

// The group that is open, from the address: /group?id=<id>
export const useOpenGroupId = () => {
  const { pathname, search } = useLocation();
  return pathname === "/group"
    ? (new URLSearchParams(search).get("id") ?? undefined)
    : undefined;
};

// What the user wrote for a group they are no longer in
const discardUnsent = (groupId: string) => {
  setDraft(groupId, "");
  setDraftReply(groupId);
  for (const message of outbox.getMessages()) {
    if (message.groupId === groupId) outbox.remove(message.clientId);
  }
};

// The groups of the user, with what is new in them
export const GroupProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { socket, isConnected } = useSocket();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const openGroupId = useOpenGroupId();
  const { isMuted, isKnown: areMutesKnown } = useMutes();
  // Until it is known, nothing pops up that may be muted
  const isQuietRef = useRef(isMuted);
  isQuietRef.current = (id) => !areMutesKnown || isMuted(id);
  const placeRef = useRef({ pathname, openGroupId });
  placeRef.current = { pathname, openGroupId };
  const [groups, setGroups] = useState<Group[]>([]);
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  // Only the answer to the newest request counts
  const lastRequestRef = useRef(0);
  // An answer does not know of what happened while it was on its way
  const changesRef = useRef(0);

  const hadSocketRef = useRef(false);

  const reload = async (): Promise<Group[] | null> => {
    const request = ++lastRequestRef.current;
    try {
      let loaded: Group[];
      let changes: number;
      let attempts = 0;
      do {
        changes = changesRef.current;
        loaded = await groupService.getAll();
        attempts += 1;
      } while (changes !== changesRef.current && attempts < 3);
      if (request !== lastRequestRef.current) return loaded;
      setGroups(loaded);
      setIsLoaded(true);
      setHasFailed(false);
      // Refused, as the user was removed meanwhile: nothing shows them any more
      for (const { groupId, delivery } of outbox.getMessages()) {
        const isGone = groupId && !loaded.some((g) => g.id === groupId);
        if (isGone && delivery === "failed") discardUnsent(groupId);
      }
      return loaded;
    } catch (error) {
      console.error("Error loading groups:", error);
      if (request === lastRequestRef.current) setHasFailed(true);
      return null;
    }
  };

  const drop = (groupId: string) => {
    changesRef.current += 1;
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    discardUnsent(groupId);
  };

  // Also after reconnecting, as messages may have been missed
  useEffect(() => {
    if (authService.isAuthenticated()) reload();
  }, [isConnected]);

  useEffect(() => {
    if (!socket) {
      if (!hadSocketRef.current) return; // The app is still starting
      hadSocketRef.current = false;
      // Signed out: the next person has their own groups
      lastRequestRef.current += 1;
      setGroups([]);
      setIsLoaded(false);
      setHasFailed(false);
      return;
    }
    hadSocketRef.current = true;

    const announce = (
      { id, name }: { id: string; name: string },
      text: string,
    ) => {
      if (document.visibilityState !== "visible") {
        notificationService.showGroupNotification(id, name, text);
        return;
      }
      if (placeRef.current.pathname === "/messages") return; // Seen in the list
      toast({
        title: name,
        description: text,
        duration: 5000,
        // Leaving the call page would hang up
        action:
          window.location.pathname === "/call" ? undefined : (
            <ToastAction
              altText="Open group"
              onClick={() => navigate(`/group?id=${id}`)}
            >
              Open
            </ToastAction>
          ),
      });
    };

    const handleChanged = ({ added, removed, madeAdmin }: GroupsChanged) => {
      changesRef.current += 1;
      if (removed) {
        if (placeRef.current.openGroupId === removed.id) navigate("/messages");
        drop(removed.id);
        toast({
          title: removed.name,
          description: `${removed.by} removed you from this group`,
        });
      }
      reload();
      if (added) announce(added, `${added.by} added you to this group`);
      if (madeAdmin) {
        toast({
          title: madeAdmin.name,
          description: "You are now an admin of this group",
        });
      }
    };

    const handleMessageChanged = (data: Message & { groupId: string }) => {
      changesRef.current += 1;
      setGroups((prev) => changeInGroup(prev, fromGroup(data)));
      if (data.isDeleted) reload(); // It may have been unread
    };

    const handleMessageRemoved = () => {
      changesRef.current += 1;
      reload(); // Another message may be the latest now
    };

    const show = (message: Message, isUnread: boolean) => {
      changesRef.current += 1;
      setGroups((prev) => addToGroup(prev, message, isUnread));
    };

    const handleMessage = (data: Message & { groupId: string }) => {
      const message = fromGroup(data);
      const isOwn = message.senderId === authService.getCurrentUser()?.id;
      const isOpen =
        document.visibilityState === "visible" &&
        placeRef.current.openGroupId === message.groupId;
      show(message, !isOwn && !isOpen);
      const group = groupsRef.current.find((g) => g.id === data.groupId);
      if (!group) reload();
      if (isOwn || isOpen || isQuietRef.current(data.groupId)) return;
      if (group) {
        announce(group, `${message.senderName}: ${describeMessage(message)}`);
      }
    };

    // There is no "group-message" event if the server already had it
    const stopListening = outbox.onSent((message) => {
      if (message.groupId) show(message, false);
    });

    const handleRead = ({ groupId, unreadCount }: GroupRead) => {
      changesRef.current += 1;
      setGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, unreadCount } : g)),
      );
      // It may be about a message on its way here, or miss one that just arrived
      if (unreadCount > 0) reload();
    };

    const handleProfile = (person: Person) =>
      setGroups((prev) => renameMember(prev, person));

    socket.on("groups-changed", handleChanged);
    socket.on("group-message", handleMessage);
    socket.on("group-message-changed", handleMessageChanged);
    socket.on("group-message-removed", handleMessageRemoved);
    socket.on("group-read", handleRead);
    socket.on("user-updated", handleProfile);
    return () => {
      stopListening();
      socket.off("groups-changed", handleChanged);
      socket.off("group-message", handleMessage);
      socket.off("group-message-changed", handleMessageChanged);
      socket.off("group-message-removed", handleMessageRemoved);
      socket.off("group-read", handleRead);
      socket.off("user-updated", handleProfile);
    };
  }, [socket, navigate, toast]);

  const put = (group: Group) => {
    changesRef.current += 1;
    setGroups((prev) => [group, ...prev.filter((g) => g.id !== group.id)]);
  };

  // The answer may be late: the user may have been removed, or someone else may
  // have changed the group since
  const update = (group: Group) => {
    changesRef.current += 1;
    setGroups((prev) => prev.map((g) => (g.id === group.id ? group : g)));
    reload();
  };

  const unreadCount = groups
    .filter((g) => !isMuted(g.id))
    .reduce((sum, g) => sum + g.unreadCount, 0);

  return (
    <GroupContext.Provider
      value={{
        groups,
        isLoaded,
        hasFailed,
        reload,
        put,
        update,
        drop,
        unreadCount,
      }}
    >
      {children}
    </GroupContext.Provider>
  );
};
