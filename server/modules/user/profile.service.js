// Tells everyone that a person's name or photo changed, and uses the new
// name in what this server sends on that person's behalf (calls, messages).
export const announceProfile = (io, user) => {
  for (const socket of io.of("/").sockets.values()) {
    if (socket.userId === user.id) socket.username = user.username;
  }
  io.emit("user-updated", {
    id: user.id,
    username: user.username,
    avatar: user.avatar,
  });
};
