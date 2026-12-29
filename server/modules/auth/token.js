import jwt from "jsonwebtoken";
import User from "../user/user.model.js";

export const createToken = (user) =>
  jwt.sign(
    { id: user._id, version: user.tokenVersion },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRE || "7d" },
  );

// Finds the user only if their tokens did not become invalid since. Accounts
// from before versions were added have none stored.
export const sameTokenVersion = ({ tokenVersion }) => ({
  tokenVersion: tokenVersion || { $in: [0, null] },
});

// The user a login token belongs to, or null if the token is not valid (any
// more). Throws if the database cannot be reached: that is not a reason to
// sign anyone out.
export const getUserFromToken = async (token) => {
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }
  const user = await User.findById(payload.id);
  // Tokens from before versions were added count as version 0
  if (!user || user.tokenVersion !== (payload.version ?? 0)) return null;
  return user;
};
