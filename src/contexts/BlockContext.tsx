import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useToast } from "@/components/ui/use-toast";
import { useSocket } from "@/contexts/SocketContext";
import { describeError } from "@/lib/errors";
import { authService } from "@/services/auth";
import { blockService, type BlockedPerson } from "@/services/blocks";

interface BlockContextType {
  blocked: BlockedPerson[];
  status: "loading" | "ready" | "error";
  isSaving: boolean; // A block or unblock is on its way to the server
  isBlocked: (userId?: string) => boolean;
  reload: () => Promise<void>;
  block: (person: BlockedPerson) => Promise<void>;
  unblock: (person: BlockedPerson) => Promise<void>;
}

const BlockContext = createContext<BlockContextType | undefined>(undefined);

export const useBlocks = () => {
  const context = useContext(BlockContext);
  if (context === undefined) {
    throw new Error("useBlocks must be used within a BlockProvider");
  }
  return context;
};

// The people the signed-in user blocked
export const BlockProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { socket, isConnected } = useSocket();
  const { toast } = useToast();
  const [blocked, setBlocked] = useState<BlockedPerson[]>([]);
  const [status, setStatus] = useState<BlockContextType["status"]>("loading");
  const [isSaving, setIsSaving] = useState(false);
  // Only the answer to the newest request counts
  const lastRequestRef = useRef(0);

  const reload = async () => {
    const request = ++lastRequestRef.current;
    try {
      const people = await blockService.getBlocked();
      if (request !== lastRequestRef.current) return;
      setBlocked(people);
      setStatus("ready");
    } catch (error) {
      if (request !== lastRequestRef.current) return;
      console.error("Error loading blocked people:", error);
      // Keep a list that was loaded before
      setStatus((prev) => (prev === "ready" ? prev : "error"));
    }
  };

  // Changes made here, in another tab or on another device
  useEffect(() => {
    if (!socket) {
      // Signed out: the next person to sign in has their own list
      lastRequestRef.current += 1;
      setBlocked([]);
      setStatus("loading");
      return;
    }
    socket.on("blocks-changed", reload);
    socket.on("contacts-changed", reload); // Someone may be gone
    return () => {
      socket.off("blocks-changed", reload);
      socket.off("contacts-changed", reload);
    };
  }, [socket]);

  // Also after reconnecting, as changes may have been missed
  useEffect(() => {
    if (authService.isAuthenticated()) reload();
  }, [isConnected]);

  const save = async (
    request: Promise<unknown>,
    apply: (people: BlockedPerson[]) => BlockedPerson[],
    failure: string,
  ) => {
    setIsSaving(true);
    try {
      await request;
      setBlocked(apply);
    } catch (error) {
      console.error("Error changing blocked people:", error);
      toast({
        title: failure,
        description: describeError(error),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
    // After a failure too: without an answer the change may have been saved
    await reload();
  };

  const withoutPerson = (people: BlockedPerson[], id: string) =>
    people.filter((person) => person.id !== id);

  const block = ({ id, username, avatar }: BlockedPerson) =>
    save(
      blockService.block(id),
      (people) => [...withoutPerson(people, id), { id, username, avatar }],
      `${username} was not blocked`,
    );

  const unblock = ({ id, username }: BlockedPerson) =>
    save(
      blockService.unblock(id),
      (people) => withoutPerson(people, id),
      `${username} was not unblocked`,
    );

  const value: BlockContextType = {
    blocked,
    status,
    isSaving,
    isBlocked: (userId) => blocked.some((person) => person.id === userId),
    reload,
    block,
    unblock,
  };

  return (
    <BlockContext.Provider value={value}>{children}</BlockContext.Provider>
  );
};
