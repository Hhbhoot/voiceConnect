import { recordDelivered } from "../chat/receipts.service.js";
import { addSocket, removeSocket, syncPresence } from "../shared/presence.js";

export default (io, socket) => {
  // User joins (identity was set from the token during the handshake)
  socket.on("join", () => {
    // Join a room with the user's ID to receive personal notifications
    socket.join(socket.userId);
    addSocket(socket.userId, socket.id);
    console.log(`📝 User joined: ${socket.username}`);
    syncPresence(io, socket.userId);
    // Messages sent while the user was away reach them now
    recordDelivered(io, socket.userId).catch((error) =>
      console.error("Record delivered error:", error),
    );
  });

  // Whether the user can see the app in this tab
  socket.on("visibility", (data) => {
    socket.data.visible = data?.visible === true;
  });

  // The user only goes offline when their last tab or device disconnects
  socket.on("disconnect", () => {
    removeSocket(socket.userId, socket.id);
    console.log(`👋 Socket disconnected: ${socket.username}`);
    syncPresence(io, socket.userId);
  });
};
