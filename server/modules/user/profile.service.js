import Block from "../block/block.model.js";
import Contact from "../contact/contact.model.js";
import Group from "../group/group.model.js";

// Tells the user's other devices, their contacts, people with a request and
// everyone in their groups that a person's name or photo changed, and uses the
// new name in what this server sends on that person's behalf (calls, messages).
export const announceProfile = async (io, user) => {
  for (const socket of io.of("/").sockets.values()) {
    if (socket.userId === user.id) socket.username = user.username;
  }
  try {
    const [viewers, groupMembers] = await Promise.all([
      Block.blockersOf(user.id).then((blockers) =>
        Contact.viewersOf(user.id, blockers),
      ),
      Group.partnersOf(user.id),
    ]);
    io.to([user.id, ...viewers, ...groupMembers]).emit("user-updated", {
      id: user.id,
      username: user.username,
      avatar: user.avatar,
    });
  } catch (error) {
    console.error("Announce profile error:", error);
  }
};
