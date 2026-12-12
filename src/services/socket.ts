import { io, Socket } from "socket.io-client";
import { API_CONFIG } from "@/config/env";
import { getDeviceId } from "./push";

const isVisible = () => document.visibilityState === "visible";

class SocketService {
  private socket: Socket | null = null;
  private readonly url: string = API_CONFIG.SOCKET_URL;
  private isConnecting: boolean = false;

  constructor() {
    // The server sends push notifications while the app is in the background
    document.addEventListener("visibilitychange", () => {
      if (this.socket?.connected) {
        this.socket.emit("visibility", { visible: isVisible() });
      }
    });
  }

  connect(userData: { id: string; username: string; avatar: string }) {
    // Don't create new connection if already connecting/connected
    if (this.isConnecting || (this.socket && this.socket.connected)) {
      return this.socket!;
    }

    this.isConnecting = true;

    // Disconnect existing connection if any
    if (this.socket) {
      this.socket.disconnect();
    }

    this.socket = io(this.url, {
      transports: ["websocket", "polling"], // Allow both transports
      timeout: 20000, // 20 second timeout
      forceNew: true, // Force new connection
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      withCredentials: true,
      // Read again for every reconnect
      auth: (send) =>
        send({
          token: localStorage.getItem("token"),
          deviceId: getDeviceId(),
          visible: isVisible(),
        }),
    });

    this.socket.on("connect", () => {
      this.isConnecting = false;
      this.socket?.emit("join", userData);
    });

    this.socket.on("connect_error", (error) => {
      this.isConnecting = false;
      console.error("❌ Socket connection error:", error);
    });

    this.socket.on("disconnect", () => {
      this.isConnecting = false;
    });

    this.socket.on("reconnect_error", (error) => {
      console.error("❌ Reconnection error:", error);
    });

    return this.socket;
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.isConnecting = false;
  }

  getSocket() {
    return this.socket;
  }
}

export const socketService = new SocketService();
