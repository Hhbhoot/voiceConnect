import mongoose from "mongoose";
import { attachmentFields } from "../chat/attachment.js";

const user = { type: mongoose.Schema.Types.ObjectId, ref: "User" };

// What is needed of the message a reply refers to, see toGroupMessage
export const QUOTED = {
  path: "replyTo",
  select: "sender type content isDeleted deletedFor createdAt",
  populate: { path: "sender", select: "username" },
};

// Kept apart from messages between two people (see chat/message.model.js), which
// have one recipient and other rules
const groupMessageSchema = new mongoose.Schema(
  {
    group: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Group",
      required: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    content: {
      type: String,
      required: [true, "Message content is required"],
      trim: true,
      maxlength: [1000, "Message cannot exceed 1000 characters"],
    },
    type: {
      type: String,
      enum: ["text", "image", "voice", "gif"],
      default: "text",
    },
    attachment: attachmentFields,
    // Chosen by the sender's app, so that retrying cannot send a message twice
    clientId: { type: String, maxlength: 64 },
    // The message this one replies to
    replyTo: { type: mongoose.Schema.Types.ObjectId, ref: "GroupMessage" },
    editedAt: Date,
    // By the sender, for everyone. The empty message stays.
    isDeleted: Boolean,
    // Members who read it, as far as the sender may know. See recordGroupRead.
    // Must not leave the server like this.
    readBy: { type: [user], default: undefined },
    // Members who deleted this message for themselves. Must not leave the server.
    deletedFor: { type: [user], default: undefined },
    // The reaction of each member by their id: { emoji, at }. See
    // chat/reactions.js, but nothing is hidden in a group.
    reactions: Object,
    // Whose reactions these are, to find them when an account is deleted
    reactors: { type: [user], default: undefined },
  },
  { timestamps: true },
);

groupMessageSchema.index({ group: 1, createdAt: -1, _id: -1 });
groupMessageSchema.index(
  { sender: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: "string" } } },
);

groupMessageSchema.index(
  { reactors: 1 },
  { partialFilterExpression: { reactors: { $exists: true } } },
);

// Members see what was written since they joined, unless they deleted it
export const visibleTo = ({ user, joinedAt }) => ({
  createdAt: { $gte: joinedAt },
  deletedFor: { $ne: user },
});

export const canSee = ({ createdAt, deletedFor }, { user, joinedAt }) =>
  createdAt >= joinedAt && !deletedFor?.some((id) => id.equals(user));

// What this member can see, newest first. Pass the oldest message already loaded
// as `before` to get the ones sent earlier.
groupMessageSchema.statics.getHistory = function (
  groupId,
  member,
  { limit, before },
) {
  return this.find({
    group: groupId,
    ...visibleTo(member),
    // The id separates messages sent in the same millisecond
    ...(before && {
      $or: [
        { createdAt: { $lt: before.createdAt } },
        { createdAt: before.createdAt, _id: { $lt: before._id } },
      ],
    }),
  })
    .populate("sender", "username avatar")
    .populate(QUOTED)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit);
};

export default mongoose.model("GroupMessage", groupMessageSchema);
