import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { ZodError } from "zod";
import PushSubscription from "../push/push.model.js";
import User from "../user/user.model.js";
import {
  isEmailAvailable,
  sendPasswordChangedEmail,
  sendPasswordResetEmail,
} from "../../service/email.service.js";
import { forgotPasswordSchema, resetPasswordSchema } from "./auth.schema.js";
import { createToken } from "./token.js";

const LINK_LIFETIME = 60 * 60 * 1000;
// Between two emails to the same person
const COOLDOWN = 2 * 60 * 1000;

const hash = (token) => createHash("sha256").update(token).digest("hex");

// Address of the website. Set by the owner, never taken from the request: that
// would let an attacker send people links to their own site.
const getAppUrl = () => process.env.APP_URL?.replace(/\/+$/, "");

const sendLink = async (email) => {
  const now = Date.now();
  const token = randomBytes(32).toString("base64url");
  // Only the hash is stored, so a leaked database contains no usable links
  const user = await User.findOneAndUpdate(
    {
      email: email.toLowerCase(),
      $or: [
        { "passwordReset.requestedAt": null },
        { "passwordReset.requestedAt": { $lt: new Date(now - COOLDOWN) } },
      ],
    },
    {
      passwordReset: {
        tokenHash: hash(token),
        requestedAt: new Date(now),
        expiresAt: new Date(now + LINK_LIFETIME),
      },
    },
  );
  if (!user) return; // Unknown address, or an email was sent just now

  try {
    // After the #, the token does not end up in server logs
    const link = `${getAppUrl()}/reset-password#token=${token}`;
    await sendPasswordResetEmail(user.email, link);
  } catch (error) {
    // Let the person try again right away
    await User.updateOne({ _id: user._id }, { $unset: { passwordReset: 1 } });
    throw error;
  }
};

export const forgotPassword = (req, res) => {
  const result = forgotPasswordSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ error: result.error.issues[0].message });
  }
  if (!isEmailAvailable() || !getAppUrl()) {
    console.error(
      "Password reset needs RESEND_API_KEY, EMAIL_FROM and APP_URL",
    );
    return res
      .status(503)
      .json({ error: "Resetting passwords is not available right now." });
  }

  // Answer first and the same for everyone: neither the text nor the time it
  // takes may tell whether someone has an account
  res.json({ message: "If the account exists, an email is on its way." });
  sendLink(result.data.email).catch((error) =>
    console.error("Password reset email error:", error.message),
  );
};

export const resetPassword = async (req, res) => {
  try {
    const { token, password } = resetPasswordSchema.parse(req.body);
    const validLink = {
      "passwordReset.tokenHash": hash(token),
      "passwordReset.expiresAt": { $gt: new Date() },
    };

    // Checked first because hashing a password takes a lot of work, and again
    // while saving so that a link cannot be used twice at the same time
    const user =
      (await User.exists(validLink)) &&
      (await User.findOneAndUpdate(
        validLink,
        {
          $set: { password: await bcrypt.hash(password, 12) },
          $inc: { tokenVersion: 1 }, // Signs out everywhere
          $unset: { passwordReset: 1 },
        },
        { returnDocument: "after" },
      ));
    if (!user) {
      return res.status(400).json({
        error: "This link has expired or was already used.",
        code: "INVALID_LINK",
      });
    }

    // Close connections that are still open, and stop their notifications
    await PushSubscription.deleteMany({ user: user._id });
    req.app.get("io").in(user.id).disconnectSockets();

    console.log(`✅ Password reset: ${user._id}`);
    sendPasswordChangedEmail(user.email).catch((error) =>
      console.error("Password changed email error:", error.message),
    );
    res.json({ user: user.toPublicJSON(), token: createToken(user) });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ error: error.issues[0].message });
    }
    console.error("Password reset error:", error);
    res.status(500).json({ error: "The password could not be changed" });
  }
};
