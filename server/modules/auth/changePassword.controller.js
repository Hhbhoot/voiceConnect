import bcrypt from "bcryptjs";
import { ZodError } from "zod";
import PushSubscription from "../push/push.model.js";
import User from "../user/user.model.js";
import {
  isEmailAvailable,
  sendPasswordChangedEmail,
} from "../../service/email.service.js";
import { changePasswordSchema } from "./auth.schema.js";
import { createToken, sameTokenVersion } from "./token.js";

export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword, deviceId } =
      changePasswordSchema.parse(req.body);
    const user = await User.findById(req.user._id);

    if (!(await user.comparePassword(currentPassword))) {
      // Not 401: the app would sign the person out
      return res
        .status(400)
        .json({ error: "The current password is not correct" });
    }

    // Saved only if no other change of password came first
    const updated = await User.findOneAndUpdate(
      { _id: user._id, ...sameTokenVersion(user) },
      {
        $set: { password: await bcrypt.hash(newPassword, 12) },
        $inc: { tokenVersion: 1 }, // Signs out the other devices
      },
      { returnDocument: "after" },
    );
    if (!updated) {
      return res
        .status(409)
        .json({ error: "Your password was just changed. Sign in again." });
    }

    // Other devices: close their connections and stop their notifications.
    // This one keeps its connection; it uses the new token from now on.
    await PushSubscription.deleteMany({
      user: updated._id,
      ...(deviceId && { deviceId: { $ne: deviceId } }),
    });
    for (const socket of await req.app
      .get("io")
      .in(updated.id)
      .fetchSockets()) {
      if (!deviceId || socket.data.deviceId !== deviceId)
        socket.disconnect(true);
    }

    console.log(`✅ Password changed: ${updated._id}`);
    if (isEmailAvailable() && updated.email) {
      sendPasswordChangedEmail(updated.email).catch((error) =>
        console.error("Password changed email error:", error.message),
      );
    }
    res.json({ user: updated.toPublicJSON(), token: createToken(updated) });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ error: error.issues[0].message });
    }
    console.error("Change password error:", error);
    res.status(500).json({ error: "The password could not be changed" });
  }
};
