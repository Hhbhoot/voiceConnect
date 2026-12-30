import mongoose from "mongoose";
import { attachmentFields } from "../chat/attachment.js";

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
  },
  { timestamps: true },
);

groupMessageSchema.index({ group: 1, createdAt: -1, _id: -1 });
groupMessageSchema.index(
  { sender: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: "string" } } },
);

// What this member can see, newest first. Pass the oldest message already loaded
// as `before` to get the ones sent earlier.
groupMessageSchema.statics.getHistory = function (
  groupId,
  { joinedAt },
  { limit, before },
) {
  return this.find({
    group: groupId,
    createdAt: { $gte: joinedAt },
    // The id separates messages sent in the same millisecond
    ...(before && {
      $or: [
        { createdAt: { $lt: before.createdAt } },
        { createdAt: before.createdAt, _id: { $lt: before._id } },
      ],
    }),
  })
    .populate("sender", "username avatar")
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit);
};

export default mongoose.model("GroupMessage", groupMessageSchema);
