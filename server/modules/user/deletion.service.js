import Block from "../block/block.model.js";
import Contact from "../contact/contact.model.js";
import Message from "../chat/message.model.js";
import PushSubscription from "../push/push.model.js";
import {
  deleteChatFile,
  deleteChatFiles,
  deleteImage,
  isUploadAvailable,
} from "../../service/cloudinary.service.js";
import Deletion from "./deletion.model.js";
import User from "./user.model.js";

// For things that were still being saved when the account was deleted, such as a
// photo on its way
const settleTime = () => Number(process.env.DELETION_SETTLE_MS) || 5 * 60000;
const sweepInterval = () =>
  Number(process.env.DELETION_SWEEP_MS) || 10 * 60 * 1000;

const forgetFiles = async ({ _id, user, avatarPublicId }) => {
  if (!isUploadAvailable()) return;
  if (avatarPublicId) await deleteImage(avatarPublicId);
  await deleteChatFiles(user);
  const { files } = await Deletion.findById(_id);
  for (const { sender, type, url } of files) {
    await deleteChatFile(sender, { type, attachment: { url } });
    await Deletion.updateOne({ _id }, { $pull: { files: { url } } });
  }
};

// Erases what is left of an account. Safe to repeat, also after it was
// interrupted. Call history of others and reports stay.
export const erase = async (deletion) => {
  const { _id, user } = deletion;
  const either = (a, b) => ({ $or: [{ [a]: user }, { [b]: user }] });
  await User.deleteOne({ _id: user });
  await Promise.all([
    PushSubscription.deleteMany({ user }),
    Contact.deleteMany(either("requester", "recipient")),
    Block.deleteMany(either("blocker", "blocked")),
  ]);

  const received = await Message.find(
    { recipient: user, type: { $in: ["image", "voice"] } },
    "sender type attachment.url",
  );
  const files = received
    .filter(({ attachment }) => attachment?.url)
    .map(({ sender, type, attachment }) => ({
      sender,
      type,
      url: attachment.url,
    }));
  if (files.length > 0) {
    await Deletion.updateOne({ _id }, { $addToSet: { files } });
  }
  await Message.deleteMany(either("sender", "recipient"));

  await forgetFiles(deletion);
  if (Date.now() - deletion.createdAt > settleTime()) {
    await Deletion.deleteOne({ _id });
  }
};

export const eraseInBackground = (deletion) =>
  erase(deletion).catch((error) =>
    // Tried again by the next sweep
    console.error("Account data could not be erased yet:", error.message),
  );

const sweep = async () => {
  try {
    for (const deletion of await Deletion.find()) {
      await eraseInBackground(deletion);
    }
  } catch (error) {
    console.error("Deleted accounts could not be checked:", error);
  }
};

// Finishes deletions that were interrupted or failed
export const startDeletionSweeps = async () => {
  await sweep();
  setTimeout(startDeletionSweeps, sweepInterval()).unref();
};
