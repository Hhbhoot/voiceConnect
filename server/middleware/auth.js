import { getUserFromToken } from "../modules/auth/token.js";
import { isValidId } from "../modules/shared/validate.js";

export const verifyToken = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    const user = token && (await getUserFromToken(token));
    if (!user) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    req.user = user;
    next();
  } catch (error) {
    // Not 401: the app would sign the user out
    console.error("Authentication error:", error);
    res.status(503).json({ error: "Please try again later" });
  }
};

// Use after verifyToken on routes with a :userId param: users may only
// access their own data.
export const requireSelf = (req, res, next) => {
  if (req.params.userId !== req.user.id) {
    return res.status(403).json({ error: "Forbidden" });
  }
  next();
};

// Reject malformed :partnerId params before they reach a query.
export const requireValidPartner = (req, res, next) => {
  if (!isValidId(req.params.partnerId)) {
    return res.status(400).json({ error: "Invalid user id" });
  }
  next();
};
