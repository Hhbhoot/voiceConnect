import User from "./user.model.js";
import Block from "../block/block.model.js";
import Contact from "../contact/contact.model.js";
import Call from "../call/call.model.js";

// Online people first, then the ones seen last. The id decides between people
// without a last seen time, so that the order says nothing about them.
const byActivity = (a, b) =>
  Number(b.isOnline) - Number(a.isOnline) ||
  (b.lastSeen ?? 0) - (a.lastSeen ?? 0) ||
  a.id.toString().localeCompare(b.id.toString());

// Get the contacts of the signed-in user, without the people they blocked
export const getUsers = async (req, res) => {
  try {
    const [contacts, blocked, blockers] = await Promise.all([
      Contact.partnersOf(req.user.id),
      Block.blockedBy(req.user.id),
      Block.blockersOf(req.user.id),
    ]);
    const users = await User.find(
      { _id: { $in: contacts, $nin: blocked } },
      "username avatar isOnline lastSeen totalCalls totalMessages joinedAt",
    );

    // Convert to public JSON format with id instead of _id
    const usersWithId = users.map((user) => {
      const publicUser = user.toPublicJSON();
      // People who blocked the signed-in user always look offline
      return blockers.includes(user.id)
        ? { ...publicUser, online: false, isOnline: false, lastSeen: undefined }
        : publicUser;
    });
    // Sorted by what is sent, not by the real status
    res.json(usersWithId.sort(byActivity));
  } catch (error) {
    console.error("Get users error:", error);
    res.status(500).json({ error: "Failed to fetch users" });
  }
};

// Get user stats
export const getUserStats = async (req, res) => {
  try {
    const { userId } = req.params;
    const { timeframe = "all" } = req.query;

    const [userStats, callStats] = await Promise.all([
      User.getUserStats(userId),
      Call.getCallStats(userId, timeframe),
    ]);

    res.json({
      user: userStats,
      calls: callStats,
    });
  } catch (error) {
    console.error("Get stats error:", error);
    res.status(500).json({ error: "Failed to fetch stats" });
  }
};

// Update user activity (helper)
export const updateUserActivity = async (userId, type) => {
  try {
    const user = await User.findById(userId);
    if (user) {
      await user.updateActivity(type);
    }
  } catch (error) {
    console.error("Error updating user activity:", error);
  }
};
