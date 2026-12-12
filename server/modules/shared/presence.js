import User from "../user/user.model.js";

// userId -> ids of that user's open sockets (one per browser tab or device).
// Kept in memory, so this works for a single server process only.
const socketsByUser = new Map();
const pendingUpdates = new Map();

export const isOnline = (userId) => socketsByUser.has(userId);

export const addSocket = (userId, socketId) => {
  if (!socketsByUser.has(userId)) socketsByUser.set(userId, new Set());
  socketsByUser.get(userId).add(socketId);
};

export const removeSocket = (userId, socketId) => {
  const sockets = socketsByUser.get(userId);
  if (!sockets) return;
  sockets.delete(socketId);
  if (sockets.size === 0) socketsByUser.delete(userId);
};

// Saves and announces whether the user is online. Updates for one user run in
// order and read the latest state, so a quick page reload (disconnect followed
// by connect) cannot leave the user marked offline.
export const syncPresence = (io, userId) => {
  const update = (pendingUpdates.get(userId) ?? Promise.resolve())
    .then(async () => {
      const online = isOnline(userId);
      const user = await User.findByIdAndUpdate(
        userId,
        { isOnline: online, lastSeen: new Date() },
        { returnDocument: "after" },
      );
      if (!user) return;
      if (online) {
        io.except(userId).emit("user-online", user.toPublicJSON());
      } else {
        io.except(userId).emit("user-offline", { id: userId });
      }
    })
    .catch((error) => console.error("Presence update error:", error))
    .finally(() => {
      if (pendingUpdates.get(userId) === update) pendingUpdates.delete(userId);
    });
  pendingUpdates.set(userId, update);
  return update;
};

// Nobody disconnects cleanly when the server stops, so clear leftovers.
export const resetPresence = () =>
  User.updateMany(
    { isOnline: true, _id: { $nin: [...socketsByUser.keys()] } },
    { isOnline: false },
  );
