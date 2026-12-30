import Block from "../block/block.model.js";
import Contact from "../contact/contact.model.js";
import { eraseEmptyGroups, leaveAllGroups } from "../group/group.service.js";
import GroupMessage from "../group/groupMessage.model.js";
import Message from "../chat/message.model.js";
import PushSubscription from "../push/push.model.js";
import {
  deleteChatFile,
  deleteChatFiles,
  isHopeless,
  isUploadAvailable,
} from "../../service/cloudinary.service.js";
import {
  deletePhoto,
  eraseUnusedPhotos,
} from "../upload/unusedPhotos.service.js";
import Deletion from "./deletion.model.js";
import User from "./user.model.js";

// For things that were still being saved when the account was deleted, such as a
// photo on its way
const settleTime = () => Number(process.env.DELETION_SETTLE_MS) || 5 * 60000;
const sweepInterval = () =>
  Number(process.env.DELETION_SWEEP_MS) || 10 * 60 * 1000;

// Deletes what others sent to this user, with the photo or recording. The message
// goes last: it says where the file is.
const eraseReceivedFiles = async (user, filter) => {
  let failure;
  const messages = Message.find(filter, "sender type attachment.url").cursor();
  for await (const message of messages) {
    try {
      const sameFile = {
        sender: message.sender,
        "attachment.url": message.attachment.url,
      };
      const isUsedElsewhere =
        (await Message.exists({ ...sameFile, recipient: { $ne: user } })) ||
        (await GroupMessage.exists(sameFile));
      if (!isUsedElsewhere) await deleteChatFile(message.sender, message);
    } catch (error) {
      if (!isHopeless(error)) {
        failure = error;
        continue; // The others can be deleted already
      }
    }
    await Message.deleteOne({ _id: message._id });
  }
  if (failure) throw failure;
};

// Erases what is left of an account. Safe to repeat, also after it was
// interrupted. Call history of others and reports stay.
const erase = async ({ _id, user, avatarPublicId, createdAt }) => {
  const either = (a, b) => ({ $or: [{ [a]: user }, { [b]: user }] });
  await User.deleteOne({ _id: user });
  await Promise.all([
    PushSubscription.deleteMany({ user }),
    Contact.deleteMany(either("requester", "recipient")),
    Block.deleteMany(either("blocker", "blocked")),
    User.updateMany(
      { muted: user },
      { $pull: { muted: user } },
      { timestamps: false },
    ),
    leaveAllGroups(user).then(eraseEmptyGroups),
  ]);

  if (isUploadAvailable()) {
    const receivedFiles = {
      recipient: user,
      type: { $in: ["image", "voice"] },
      "attachment.url": { $type: "string" },
    };
    await Message.deleteMany({
      ...either("sender", "recipient"),
      $nor: [receivedFiles],
    });
    if (avatarPublicId) await deletePhoto(avatarPublicId);
    await deleteChatFiles(user);
    await eraseReceivedFiles(user, receivedFiles);
  } else {
    await Message.deleteMany(either("sender", "recipient"));
  }

  if (Date.now() - createdAt > settleTime()) await Deletion.deleteOne({ _id });
};

export const eraseInBackground = (deletion) =>
  erase(deletion).catch((error) =>
    // Tried again by the next sweep. Never log the whole error: Cloudinary adds
    // our key and secret to it.
    console.error(
      "Account data could not be erased yet:",
      error.message ?? error.error?.message,
    ),
  );

const sweep = async (filter) => {
  try {
    const deletions = await Deletion.find(filter);
    // First, as waiting for the file storage can take long
    await User.deleteMany({ _id: { $in: deletions.map(({ user }) => user) } });
    for (const deletion of deletions) await eraseInBackground(deletion);
    await eraseEmptyGroups(); // Those that could not be erased at once
    // Newer ones may be about to be used
    const settled = new Date(Date.now() - settleTime());
    await eraseUnusedPhotos({ notedAt: { $lt: settled } });
  } catch (error) {
    console.error("Deleted accounts could not be checked:", error);
  }
};

// Finishes deletions that were interrupted or failed. Later ones wait until they
// settled: the request may still be busy with them.
export const startDeletionSweeps = async () => {
  await sweep({});
  const repeat = async () => {
    await sweep({ createdAt: { $lt: new Date(Date.now() - settleTime()) } });
    setTimeout(repeat, sweepInterval()).unref();
  };
  setTimeout(repeat, sweepInterval()).unref();
};
