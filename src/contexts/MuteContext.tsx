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
import { muteService } from "@/services/mutes";

const RETRY_DELAY = 30 * 1000;

interface MuteContextType {
  muted: string[]; // Ids of people and groups
  isKnown: boolean; // False until they were loaded, or could not be
  isMuted: (chatId?: string) => boolean;
  setMuted: (
    chat: { id: string; name: string },
    isMuted: boolean,
  ) => Promise<void>;
}

const MuteContext = createContext<MuteContextType | undefined>(undefined);

export const useMutes = () => {
  const context = useContext(MuteContext);
  if (context === undefined) {
    throw new Error("useMutes must be used within a MuteProvider");
  }
  return context;
};

// The people and groups whose messages do not notify the user, on all devices
export const MuteProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { socket, isConnected } = useSocket();
  const { toast } = useToast();
  const [muted, setMutedIds] = useState<string[]>([]);
  const [isKnown, setIsKnown] = useState(false);
  const savedRef = useRef<string[]>([]); // As the server has them
  // Only the answer to the newest request counts
  const lastRequestRef = useRef(0);
  const retryRef = useRef<ReturnType<typeof setTimeout>>();
  // One change at a time, so that the last one counts
  const savingRef = useRef<Promise<unknown>>(Promise.resolve());
  const waitingRef = useRef(0); // Changes that are not saved yet

  const reload = async () => {
    // What the user chose last stays. It is loaded again after that.
    if (waitingRef.current > 0) return;
    const request = ++lastRequestRef.current;
    clearTimeout(retryRef.current);
    try {
      const ids = await muteService.getMuted();
      if (request !== lastRequestRef.current) return;
      savedRef.current = ids;
      setMutedIds(ids);
    } catch (error) {
      console.error("Error loading muted chats:", error);
      if (request !== lastRequestRef.current) return;
      retryRef.current = setTimeout(reload, RETRY_DELAY);
    }
    setIsKnown(true);
  };

  // Changes made here, in another tab or on another device
  useEffect(() => {
    if (!socket) {
      // Signed out: the next person has their own list
      lastRequestRef.current += 1;
      clearTimeout(retryRef.current);
      savedRef.current = [];
      setMutedIds([]);
      setIsKnown(false);
      return;
    }
    const handleGroups = ({ added }: { added?: unknown }) => {
      if (added) reload(); // Someone who is back starts unmuted
    };
    socket.on("mutes-changed", reload);
    socket.on("groups-changed", handleGroups);
    return () => {
      socket.off("mutes-changed", reload);
      socket.off("groups-changed", handleGroups);
    };
  }, [socket]);

  // Also after reconnecting, as changes may have been missed
  useEffect(() => {
    if (authService.isAuthenticated()) reload();
  }, [isConnected]);

  const setMuted: MuteContextType["setMuted"] = async ({ id, name }, mute) => {
    const change = (ids: string[]) => [
      ...ids.filter((other) => other !== id),
      ...(mute ? [id] : []),
    ];
    lastRequestRef.current += 1; // An answer on its way does not know this yet
    waitingRef.current += 1;
    setMutedIds(change);
    const saving = savingRef.current.then(() => muteService.setMuted(id, mute));
    savingRef.current = saving.catch(() => {});
    try {
      await saving;
      savedRef.current = change(savedRef.current);
    } catch (error) {
      console.error("Error muting chat:", error);
      toast({
        title: `${name} was not ${mute ? "muted" : "unmuted"}`,
        description: describeError(error),
        variant: "destructive",
      });
    }
    waitingRef.current -= 1;
    if (waitingRef.current > 0) return;
    setMutedIds(savedRef.current);
    await reload(); // Without an answer the change may have been saved
  };

  return (
    <MuteContext.Provider
      value={{
        muted,
        isKnown,
        isMuted: (chatId) => !!chatId && muted.includes(chatId),
        setMuted,
      }}
    >
      {children}
    </MuteContext.Provider>
  );
};
