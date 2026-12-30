import Block from "../block/block.model.js";
import Group from "../group/group.model.js";
import User from "../user/user.model.js";
import Message from "./message.model.js";

// For the number on the app's icon: unread messages of people and in groups,
// without those the user blocked or muted. A notification is sent without it if
// counting fails.
export const countUnread = async (userId) => {
  try {
    const [blocked, muted] = await Promise.all([
      Block.blockedBy(userId),
      User.mutedBy(userId),
    ]);
    const [inChats, inGroups] = await Promise.all([
      Message.getUnreadCount(userId, [...blocked, ...muted]),
      Group.getUnreadCount(userId, muted),
    ]);
    return inChats + inGroups;
  } catch (error) {
    console.error("Error counting unread messages:", error);
  }
};
