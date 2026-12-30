import { Server } from "socket.io";
import { getUserFromToken } from "./modules/auth/token.js";
import { allSocketsRoomId } from "./modules/shared/validate.js";
import userSocketHandler from "./modules/user/user.socket.js";
import chatSocketHandler from "./modules/chat/chat.socket.js";
import groupSocketHandler from "./modules/group/group.socket.js";
import callSocketHandler from "./modules/call/call.socket.js";

export const InitializeSocket = (server) => {
  const io = new Server(server, {
    transports: ["websocket", "polling"],
    allowUpgrades: true,
    pingInterval: 30000,
    pingTimeout: 60000,
    cors: {
      origin: process.env.ALLOWED_ORIGINS?.split(",") || "*",
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const { token } = socket.handshake.auth;
      const user = token && (await getUserFromToken(token));
      if (!user) {
        // The app signs the user out when it receives this text
        return next(new Error("Authentication error"));
      }
      // The only source of identity for this socket. Event handlers must never
      // take the current user's ID from the event payload.
      socket.userId = user.id;
      socket.username = user.username;
      // Used to decide which devices need a push notification
      const { deviceId, visible } = socket.handshake.auth;
      socket.data.deviceId = typeof deviceId === "string" ? deviceId : null;
      socket.data.visible = visible === true;
      next();
    } catch (error) {
      console.error("Socket authentication error:", error);
      next(new Error("Server error"));
    }
  });

  io.on("connection", (socket) => {
    console.log("User connected:", socket.userId);
    socket.join(allSocketsRoomId(socket.userId));

    // Initialize module socket handlers
    userSocketHandler(io, socket);
    chatSocketHandler(io, socket);
    groupSocketHandler(io, socket);
    callSocketHandler(io, socket);
  });

  return io;
};
