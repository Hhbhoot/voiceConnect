// IDs from clients must be plain 24-character hex strings. Anything else
// (objects such as { $ne: null }, arrays, room names) could change the meaning
// of a Mongo query or address another user's socket room.
export const isValidId = (id) =>
  typeof id === "string" && /^[0-9a-f]{24}$/i.test(id);

// Room shared by the two participants of a chat
export const chatRoomId = (userId, partnerId) =>
  [userId, partnerId].sort().join("-");

// Room with every socket of a user, also before it sent "join". For leaving a
// user out of an event; to reach them, use the room named after their id.
export const allSocketsRoomId = (userId) => `all-${userId}`;
