import Message from "./message.model.js";
import Block from "../block/block.model.js";
import Contact from "../contact/contact.model.js";
import { recordRead } from "./receipts.service.js";
import { isValidId } from "../shared/validate.js";

const MAX_PAGE_SIZE = 500; // To go back to an old message

// Get chat messages, oldest first. ?before=<message id> returns earlier ones.
export const getMessages = async (req, res) => {
  try {
    const { userId, partnerId } = req.params;
    const requested = Number.parseInt(req.query.limit, 10) || 50;
    const limit = Math.min(Math.max(requested, 1), MAX_PAGE_SIZE);

    let before = null;
    if (req.query.before !== undefined) {
      before =
        isValidId(req.query.before) &&
        (await Message.findOne({
          _id: req.query.before,
          $or: [
            { sender: userId, recipient: partnerId },
            { sender: partnerId, recipient: userId },
          ],
          hiddenFor: { $ne: userId },
        }));
      if (!before) {
        return res.status(400).json({ error: "Invalid message id" });
      }
    }

    const messages = await Message.getConversation(userId, partnerId, {
      limit,
      before,
    });

    // Reverse to get chronological order
    res.json(messages.reverse().map((m) => m.toJSONFor(userId)));
  } catch (error) {
    console.error("Get chat messages error:", error);
    res.status(500).json({ error: "Failed to fetch messages" });
  }
};

// Get recent conversations
export const getConversations = async (req, res) => {
  try {
    const { userId } = req.params;
    const [conversations, contacts, blocked, blockers] = await Promise.all([
      Message.getRecentConversations(userId),
      Contact.partnersOf(userId),
      Block.blockedBy(userId),
      Block.blockersOf(userId),
    ]);
    res.json(
      conversations.map((conversation) => {
        const partnerId = conversation._id.toString();
        return {
          ...conversation,
          // People who blocked this user, or are not contacts any more, always
          // look offline
          user: {
            ...conversation.user,
            isContact: contacts.includes(partnerId),
            ...((blockers.includes(partnerId) ||
              !contacts.includes(partnerId)) && {
              isOnline: false,
              lastSeen: undefined,
            }),
          },
          unreadCount: blocked.includes(partnerId)
            ? 0
            : conversation.unreadCount,
        };
      }),
    );
  } catch (error) {
    console.error("Get conversations error:", error);
    res.status(500).json({ error: "Failed to fetch conversations" });
  }
};

// Mark conversation as read
export const markAsRead = async (req, res) => {
  try {
    const { userId, partnerId } = req.params;
    await recordRead(req.app.get("io"), userId, partnerId.toLowerCase());
    res.json({ message: "Messages marked as read" });
  } catch (error) {
    console.error("Mark as read error:", error);
    res.status(500).json({ error: "Failed to mark messages as read" });
  }
};
