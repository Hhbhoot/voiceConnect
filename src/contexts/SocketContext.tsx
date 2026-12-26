import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { socketService } from "@/services/socket";
import { authService, type User } from "@/services/auth";
import { outbox } from "@/services/outbox";
import { enablePush } from "@/services/push";
import { getSettings } from "@/services/settings";
import { Socket } from "socket.io-client";

interface SocketContextType {
  socket: Socket | null;
  isConnected: boolean;
  connectSocket: (user: User) => void;
  disconnectSocket: () => void;
}

const SocketContext = createContext<SocketContextType | undefined>(undefined);

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (context === undefined) {
    throw new Error("useSocket must be used within a SocketProvider");
  }
  return context;
};

interface SocketProviderProps {
  children: React.ReactNode;
}

export const SocketProvider: React.FC<SocketProviderProps> = ({ children }) => {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const userIdRef = useRef<string>(); // Signed in in this tab

  const connectSocket = (user: User) => {
    // Prevent multiple connections for the same user
    if (isConnecting || (socket && socket.connected)) {
      return;
    }

    setIsConnecting(true);
    userIdRef.current = user.id;

    const newSocket = socketService.connect(user);

    outbox.open(user.id);

    // Handle connection events
    newSocket.on("connect", () => {
      setIsConnected(true);
      setIsConnecting(false);
      outbox.connected();

      // Refreshes the subscription; the dashboard asks for the permission
      if (getSettings().notifications) enablePush();
    });

    newSocket.on("disconnect", (reason) => {
      setIsConnected(false);
      setIsConnecting(false);
      // The client does not reconnect by itself after this. Trying shows
      // whether the session has ended, see connect_error.
      if (reason === "io server disconnect") newSocket.connect();
    });

    newSocket.on("connect_error", (error) => {
      setIsConnected(false);
      setIsConnecting(false);
      console.error("Socket connection error:", error);
      if (error.message === "Authentication error") authService.endSession();
    });

    setSocket(newSocket);
  };

  const disconnectSocket = () => {
    userIdRef.current = undefined;
    if (socket) {
      socket.disconnect();
      socketService.disconnect();
      setSocket(null);
      setIsConnected(false);
      setIsConnecting(false);
    }
  };

  // Auto-connect if user is logged in when the app starts
  useEffect(() => {
    const user = authService.getCurrentUser();
    if (user && !socket && !isConnecting) {
      connectSocket(user);
    }
  }, []); // Empty dependency array to run only once on mount

  // Clean up socket on unmount of the entire app
  useEffect(() => {
    return () => {
      if (socket) {
        socket.disconnect();
        socketService.disconnect();
      }
    };
  }, [socket]);

  // Listen for login events to auto-connect
  useEffect(() => {
    const handleUserLogin = () => {
      const user = authService.getCurrentUser();
      // Signed out in another tab, and maybe in as someone else. This tab must
      // not go on as the previous user.
      if (userIdRef.current && userIdRef.current !== user?.id) {
        window.location.assign("/");
        return;
      }
      if (user && !socket && !isConnecting) {
        connectSocket(user);
      }
    };

    // Listen for storage changes (when user logs in from another tab or after login)
    window.addEventListener("storage", handleUserLogin);

    return () => {
      window.removeEventListener("storage", handleUserLogin);
    };
  }, [socket, isConnecting]);

  const value: SocketContextType = {
    socket,
    isConnected,
    connectSocket,
    disconnectSocket,
  };

  return (
    <SocketContext.Provider value={value}>{children}</SocketContext.Provider>
  );
};
