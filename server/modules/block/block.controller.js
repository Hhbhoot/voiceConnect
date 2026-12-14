import Block from "./block.model.js";
import User from "../user/user.model.js";
import { endCallBetween } from "../call/call.socket.js";
import { syncPresenceFor } from "../shared/presence.js";

const handleError = (res, error, message) => {
  console.error(`${message}:`, error);
  res.status(500).json({ error: message });
};

// The people the signed-in user blocked
export const getBlocked = async (req, res) => {
  try {
    const blocks = await Block.find({ blocker: req.user._id }).populate(
      "blocked",
      "username avatar",
    );
    const people = blocks
      .filter(({ blocked }) => blocked) // null if the account was deleted
      .map(({ blocked }) => ({
        id: blocked.id,
        username: blocked.username,
        avatar: blocked.avatar,
      }))
      .sort((a, b) => a.username.localeCompare(b.username));
    res.json(people);
  } catch (error) {
    handleError(res, error, "Failed to fetch blocked people");
  }
};

export const block = async (req, res) => {
  try {
    const userId = req.user.id;
    const partnerId = req.params.partnerId.toLowerCase();
    if (partnerId === userId) {
      return res.status(400).json({ error: "You cannot block yourself" });
    }
    if (!(await User.exists({ _id: partnerId }))) {
      return res.status(404).json({ error: "This user no longer exists" });
    }

    const pair = { blocker: userId, blocked: partnerId };
    const result = await Block.updateOne(pair, pair, { upsert: true }).catch(
      (error) => {
        // Blocked by another request at the same moment
        if (error.code !== 11000) throw error;
      },
    );

    const io = req.app.get("io");
    endCallBetween(io, userId, partnerId);
    // Only to the user's own tabs and devices. The second event clears the
    // unread count of this chat.
    io.to(userId).emit("blocks-changed");
    io.to(userId).emit("messages-read", { conversationId: partnerId, userId });
    // Repeating the request sends the blocked person nothing
    if (result?.upsertedCount) syncPresenceFor(io, userId, partnerId);

    res.json({ message: "Blocked" });
  } catch (error) {
    handleError(res, error, "Failed to block this person");
  }
};

export const unblock = async (req, res) => {
  try {
    const userId = req.user.id;
    const partnerId = req.params.partnerId.toLowerCase();
    if (partnerId === userId) {
      return res.status(400).json({ error: "You cannot unblock yourself" });
    }

    const { deletedCount } = await Block.deleteOne({
      blocker: userId,
      blocked: partnerId,
    });
    if (deletedCount > 0) {
      const io = req.app.get("io");
      io.to(userId).emit("blocks-changed");
      syncPresenceFor(io, userId, partnerId);
    }

    res.json({ message: "Unblocked" });
  } catch (error) {
    handleError(res, error, "Failed to unblock this person");
  }
};
