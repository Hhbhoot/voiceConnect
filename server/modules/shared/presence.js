import Block from "../block/block.model.js";
import Contact from "../contact/contact.model.js";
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

// Updates for one user run in order and read the latest state, so a quick page
// reload (disconnect followed by connect) cannot leave the user marked offline.
const queueUpdate = (userId, run) => {
  const update = (pendingUpdates.get(userId) ?? Promise.resolve())
    .then(run)
    .catch((error) => console.error("Presence update error:", error))
    .finally(() => {
      if (pendingUpdates.get(userId) === update) pendingUpdates.delete(userId);
    });
  pendingUpdates.set(userId, update);
  return update;
};

// Saves whether the user is online and tells their contacts, except people they
// blocked
export const syncPresence = (io, userId) =>
  queueUpdate(userId, async () => {
    const online = isOnline(userId);
    const user = await User.findByIdAndUpdate(
      userId,
      { isOnline: online, lastSeen: new Date() },
      { returnDocument: "after" },
    );
    if (!user) return;
    const [contacts, blocked] = await Promise.all([
      Contact.partnersOf(userId),
      Block.blockedBy(userId),
    ]);
    const viewers = contacts.filter((id) => !blocked.includes(id));
    if (viewers.length === 0) return; // Without a room, everyone would be told
    const others = io.to(viewers);
    if (online) {
      others.emit("user-online", user.toPublicJSON());
    } else {
      others.emit("user-offline", { id: userId });
    }
  });

// After the user blocked or unblocked this contact: blocked people always see
// the user as offline, without the time they were last seen.
export const syncPresenceFor = (io, userId, partnerId) =>
  queueUpdate(userId, async () => {
    if (!(await Contact.areContacts(userId, partnerId))) return;
    const [user, { byUser }] = await Promise.all([
      User.findById(userId),
      Block.between(userId, partnerId),
    ]);
    if (byUser) {
      io.to(partnerId).emit("user-offline", { id: userId, lastSeen: null });
    } else if (user?.isOnline) {
      io.to(partnerId).emit("user-online", user.toPublicJSON());
    }
  });

// Nobody disconnects cleanly when the server stops, so clear leftovers.
export const resetPresence = () =>
  User.updateMany(
    { isOnline: true, _id: { $nin: [...socketsByUser.keys()] } },
    { isOnline: false },
  );
