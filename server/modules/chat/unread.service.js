import Block from "../block/block.model.js";
import Group from "../group/group.model.js";
import Message from "./message.model.js";

// For the number on the app's icon: unread messages of people and in groups. A
// notification is sent without it if counting fails.
export const countUnread = async (userId) => {
  try {
    const [inChats, inGroups] = await Promise.all([
      Block.blockedBy(userId).then((blocked) =>
        Message.getUnreadCount(userId, blocked),
      ),
      Group.getUnreadCount(userId),
    ]);
    return inChats + inGroups;
  } catch (error) {
    console.error("Error counting unread messages:", error);
  }
};
