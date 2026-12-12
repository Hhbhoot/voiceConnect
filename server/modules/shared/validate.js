// IDs from clients must be plain 24-character hex strings. Anything else
// (objects such as { $ne: null }, arrays, room names) could change the meaning
// of a Mongo query or address another user's socket room.
export const isValidId = (id) =>
  typeof id === "string" && /^[0-9a-f]{24}$/i.test(id);

// Room shared by the two participants of a chat
export const chatRoomId = (userId, partnerId) =>
  [userId, partnerId].sort().join("-");
