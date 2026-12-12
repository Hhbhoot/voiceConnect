import Call from "./call.model.js";

// Get call history
export const getCallHistory = async (req, res) => {
  try {
    const { userId } = req.params;
    const { page = 1, limit = 50 } = req.query;

    const calls = await Call.getUserCallHistory(userId, {
      page: parseInt(page),
      limit: parseInt(limit),
    });

    res.json(calls);
  } catch (error) {
    console.error("Get call history error:", error);
    res.status(500).json({ error: "Failed to fetch call history" });
  }
};

// Clear the user's own history. The other participant keeps theirs.
export const clearCallHistory = async (req, res) => {
  try {
    await Call.clearHistoryFor(req.user.id);
    res.json({ message: "Call history cleared" });
  } catch (error) {
    console.error("Clear call history error:", error);
    res.status(500).json({ error: "Failed to clear call history" });
  }
};

// Servers that help two browsers connect. STUN is enough on most home networks;
// strict mobile and office networks also need a TURN server to relay the call.
export const getIceServers = (req, res) => {
  const iceServers = [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  ];

  const { TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL } = process.env;
  if (TURN_URLS) {
    iceServers.push({
      urls: TURN_URLS.split(",").map((url) => url.trim()),
      username: TURN_USERNAME,
      credential: TURN_CREDENTIAL,
    });
  }

  res.json({ iceServers });
};
