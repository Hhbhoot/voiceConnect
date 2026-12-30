import { ZodError } from "zod";
import { sameTokenVersion } from "../auth/token.js";
import Block from "../block/block.model.js";
import { endCallOf } from "../call/call.socket.js";
import Message from "../chat/message.model.js";
import Contact from "../contact/contact.model.js";
import Group from "../group/group.model.js";
import { leaveAllGroups } from "../group/group.service.js";
import { allSocketsRoomId } from "../shared/validate.js";
import {
  isEmailAvailable,
  sendAccountDeletedEmail,
} from "../../service/email.service.js";
import Deletion from "./deletion.model.js";
import { eraseInBackground } from "./deletion.service.js";
import { deleteAccountSchema } from "./profile.schema.js";
import User from "./user.model.js";

// The app that asked gets the answer first and signs out by itself
const DISCONNECT_DELAY = 1000;

// Everyone who sees this person in one of their lists
const findViewers = async (userId) => {
  const people = await Promise.all([
    Contact.viewersOf(userId, await Block.blockersOf(userId)),
    Message.distinct("sender", { recipient: userId }),
    Message.distinct("recipient", { sender: userId }),
  ]);
  return [...new Set(people.flat().map(String))].filter((id) => id !== userId);
};

export const deleteAccount = async (req, res) => {
  try {
    const { password } = deleteAccountSchema.parse(req.body);
    if (!(await req.user.comparePassword(password))) {
      // Not 401: the app would sign the person out
      return res.status(400).json({ error: "The password is not correct" });
    }
    const { user } = req;
    const [viewers, groupMembers] = await Promise.all([
      findViewers(user.id),
      Group.partnersOf(user.id),
    ]);
    // Only now: it may have changed while the password was checked
    const { avatarPublicId } =
      (await User.findById(user._id).select("+avatarPublicId")) ?? {};

    // First, so that the data is erased whatever happens next
    const deletion = await Deletion.findOneAndUpdate(
      { user: user._id },
      { $setOnInsert: { avatarPublicId } },
      { upsert: true, returnDocument: "after" },
    );
    try {
      // Only if the password was not changed in the meantime
      await User.deleteOne({ _id: user._id, ...sameTokenVersion(user) });
    } catch (error) {
      // Must not happen later, after the person was told that it failed
      await Deletion.deleteOne({ _id: deletion._id });
      throw error;
    }
    if (await User.exists({ _id: user._id })) {
      await Deletion.deleteOne({ _id: deletion._id });
      return res
        .status(409)
        .json({ error: "Your password was just changed. Sign in again." });
    }
    res.json({ message: "Deleted" });
    console.log(`🗑️ Account deleted: ${user._id}`);

    const io = req.app.get("io");
    endCallOf(io, user.id);
    if (viewers.length > 0) io.to(viewers).emit("contacts-changed", {});
    setTimeout(
      () => io.in(allSocketsRoomId(user.id)).disconnectSockets(true),
      DISCONNECT_DELAY,
    );
    // First without the files, which can take long: the others are told once the
    // messages are gone
    leaveAllGroups(user._id)
      .catch((error) => console.error("Leave groups error:", error))
      .finally(() => {
        if (groupMembers.length > 0) {
          io.to(groupMembers).emit("groups-changed", { deletedUser: user.id });
        }
        eraseInBackground(deletion);
      });
    if (isEmailAvailable() && user.email) {
      sendAccountDeletedEmail(user.email).catch((error) =>
        console.error("Account deleted email error:", error.message),
      );
    }
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ error: error.issues[0].message });
    }
    console.error("Delete account error:", error);
    if (!res.headersSent) {
      res.status(500).json({ error: "The account could not be deleted" });
    }
  }
};
