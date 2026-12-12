import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import User from "./modules/user/user.model.js";
import userSocketHandler from "./modules/user/user.socket.js";
import chatSocketHandler from "./modules/chat/chat.socket.js";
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
    const token = socket.handshake.auth.token;
    if (!token) {
      return next(new Error("Authentication error"));
    }
    try {
      const decodedToken = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decodedToken.id);
      if (!user) {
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
      next(new Error("Authentication error"));
    }
  });

  io.on("connection", (socket) => {
    console.log("User connected:", socket.userId);

    // Initialize module socket handlers
    userSocketHandler(io, socket);
    chatSocketHandler(io, socket);
    callSocketHandler(io, socket);
  });

  return io;
};
