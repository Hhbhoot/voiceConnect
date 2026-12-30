import { fromAttachment } from "../chat/attachment.js";
import Message, { QUOTE_LENGTH } from "../chat/message.model.js";
import { visibleReactions } from "../chat/reactions.js";
import {
  deleteChatFile,
  deleteImage,
  isHopeless,
  isUploadAvailable,
} from "../../service/cloudinary.service.js";
import User from "../user/user.model.js";
import Group, { MAX_MEMBERS } from "./group.model.js";
import GroupMessage, { canSee } from "./groupMessage.model.js";
import GroupPhoto from "./groupPhoto.model.js";

// The start of the message a reply refers to, as this member may see it
const toQuote = (original, member) => {
  if (!original) return undefined;
  if (original.isDeleted || !original.sender || !canSee(original, member)) {
    return { id: original.id, isDeleted: true };
  }
  return {
    id: original.id,
    senderId: original.sender.id,
    senderName: original.sender.username, // They may have left the group
    type: original.type,
    content: [...original.content].slice(0, QUOTE_LENGTH).join(""),
  };
};

// The message as this member may see it. `sender` is the person who wrote it.
// Populate QUOTED first. Without a member, there is no quote.
export const toGroupMessage = (message, sender, member) => ({
  id: String(message._id),
  clientId: message.clientId,
  groupId: String(message.group),
  senderId: String(sender?._id ?? message.sender),
  senderName: sender?.username,
  senderAvatar: sender?.avatar,
  content: message.content,
  timestamp: message.createdAt,
  type: message.type,
  isEdited: message.editedAt ? true : undefined,
  editedAt: message.editedAt,
  isDeleted: message.isDeleted || undefined,
  replyTo: member && toQuote(message.replyTo, member),
  reactions: visibleReactions(message),
  ...fromAttachment(message.type, message.attachment),
});

export const viewersOf = (group, message) =>
  group.members.filter((member) => canSee(message, member));

// Tells every tab and device of the members about a new or changed message.
// Populate QUOTED first.
export const emitGroupMessage = (io, event, group, message, sender) => {
  const { replyTo } = message;
  const viewers = viewersOf(group, message);
  // Some may not see the message it replies to
  const seesQuote = (member) => !replyTo || canSee(replyTo, member);
  for (const members of [
    viewers.filter(seesQuote),
    viewers.filter((member) => !seesQuote(member)),
  ]) {
    if (members.length === 0) continue; // Without a room, everyone would get it
    io.to(members.map(({ user }) => user.toString())).emit(
      event,
      toGroupMessage(message, sender, members[0]),
    );
  }
};

// These groups as this user sees them, the ones with the latest news first
export const describeGroups = async (groups, userId) => {
  const activity = await Group.getActivity(
    userId,
    groups.map((group) => group._id),
  );
  const ids = groups.flatMap((group) => [
    ...group.memberIds(),
    String(activity.get(group.id)?.lastMessage?.sender ?? group.createdBy),
  ]);
  const users = await User.find(
    { _id: { $in: [...new Set(ids)] } },
    "username avatar",
  );
  const people = new Map(users.map((user) => [user.id, user]));

  return groups
    .map((group) => {
      const { lastMessage, unreadCount = 0 } = activity.get(group.id) ?? {};
      return {
        id: group.id,
        name: group.name,
        avatar: group.avatar,
        createdAt: group.createdAt,
        createdBy: String(group.createdBy),
        members: group.members
          // Someone may just have deleted their account
          .filter((member) => people.has(String(member.user)))
          .map(({ user, isAdmin }) => {
            const { id, username, avatar } = people.get(String(user));
            return { id, username, avatar, isAdmin };
          }),
        lastMessage: people.has(String(lastMessage?.sender))
          ? toGroupMessage(lastMessage, people.get(String(lastMessage.sender)))
          : undefined,
        unreadCount,
      };
    })
    .sort(
      (a, b) =>
        (b.lastMessage?.timestamp ?? b.createdAt) -
        (a.lastMessage?.timestamp ?? a.createdAt),
    );
};

// The members of all groups where this user is, was or left something
export const everyoneAround = async (userId) => {
  const groups = await GroupMessage.distinct("group", {
    $or: [{ sender: userId }, { reactors: userId }],
  });
  const members = await Group.distinct("members.user", {
    $or: [{ "members.user": userId }, { _id: { $in: groups } }],
  });
  return members.map(String).filter((id) => id !== String(userId));
};

// Takes someone out. A group always keeps an admin: without one, the member who
// is there longest. In one step, so that it holds when several leave at once.
const without = (user) => {
  const others = {
    $filter: { input: "$members", cond: { $ne: ["$$this.user", user] } },
  };
  const first = {
    $mergeObjects: [{ $first: "$members" }, { isAdmin: true }],
  };
  return [
    { $set: { members: others } },
    {
      $set: {
        members: {
          $cond: [
            {
              $or: [
                { $eq: ["$members", []] },
                { $in: [true, "$members.isAdmin"] },
              ],
            },
            "$members",
            {
              $concatArrays: [
                [first],
                { $slice: ["$members", 1, MAX_MEMBERS] },
              ],
            },
          ],
        },
        isEmpty: { $cond: [{ $eq: ["$members", []] }, true, "$$REMOVE"] },
      },
    },
  ];
};

// The group without this person, or null if it does not match the filter. Call
// eraseEmptyGroups if nobody is left.
export const removeMember = (filter, user) =>
  Group.findOneAndUpdate(filter, without(user), {
    new: true,
    updatePipeline: true,
  });

// For a deleted account: takes the person out of all groups and erases what they
// wrote there. Safe to repeat, also after it was interrupted.
export const leaveAllGroups = async (user) => {
  await Group.updateMany({ "members.user": user }, without(user), {
    updatePipeline: true,
  });
  // Also in groups they left before
  await GroupMessage.deleteMany({ sender: user });
  await GroupMessage.updateMany(
    { reactors: user },
    { $unset: { [`reactions.${user}`]: 1 }, $pull: { reactors: user } },
    { timestamps: false },
  );
};

// Deletes the photo or recording of a message that is gone, unless it was also
// sent somewhere else
export const eraseFile = async (message) => {
  if (!message.attachment?.url) return;
  const sameFile = {
    sender: message.sender,
    "attachment.url": message.attachment.url,
  };
  const isUsedElsewhere =
    (await Message.exists(sameFile)) ||
    (await GroupMessage.exists({ ...sameFile, _id: { $ne: message._id } }));
  if (isUsedElsewhere) return;
  try {
    await deleteChatFile(message.sender, message);
  } catch (error) {
    if (!isHopeless(error)) throw error;
  }
};

// Call this before a photo may become unused, so that it is not forgotten
export const notePhotos = async (publicIds) => {
  const notes = publicIds.filter(Boolean).map((publicId) => ({
    updateOne: {
      filter: { publicId },
      update: { $set: { notedAt: new Date() } },
      upsert: true,
    },
  }));
  if (notes.length > 0) await GroupPhoto.bulkWrite(notes);
};

// Deletes the noted photos that no group uses. Safe to repeat. What fails is
// tried again by the sweeps in user/deletion.service.js.
export const eraseUnusedPhotos = async (filter) => {
  if (!isUploadAvailable()) return;
  for (const { _id, publicId, notedAt } of await GroupPhoto.find(filter)) {
    try {
      if (!(await Group.exists({ avatarPublicId: publicId }))) {
        await deletePhoto(publicId);
      }
      // Unless it was noted again since
      await GroupPhoto.deleteOne({ _id, notedAt });
    } catch (error) {
      // Never log the whole error: Cloudinary adds our key and secret to it
      console.error(
        "A group photo could not be deleted yet:",
        error.message ?? error.error?.message,
      );
    }
  }
};

const deletePhoto = async (publicId) => {
  try {
    await deleteImage(publicId);
  } catch (error) {
    if (!isHopeless(error)) throw error;
  }
};

// Erases the groups everyone left, with their photos and recordings. Safe to
// repeat. What fails is tried again by the sweeps in user/deletion.service.js.
export const eraseEmptyGroups = async () => {
  const groups = await Group.find({ isEmpty: true }, "+avatarPublicId");
  for (const { _id, avatarPublicId } of groups) {
    try {
      if (isUploadAvailable()) {
        if (avatarPublicId) await deletePhoto(avatarPublicId);
        const messages = GroupMessage.find(
          {
            group: _id,
            type: { $in: ["image", "voice"] },
            "attachment.url": { $type: "string" },
          },
          "sender type attachment.url",
        ).cursor();
        for await (const message of messages) {
          await eraseFile(message);
          await GroupMessage.deleteOne({ _id: message._id });
        }
      }
      await GroupMessage.deleteMany({ group: _id });
      await Group.deleteOne({ _id });
    } catch (error) {
      // Never log the whole error: Cloudinary adds our key and secret to it
      console.error(
        "A group could not be erased yet:",
        error.message ?? error.error?.message,
      );
    }
  }
};
