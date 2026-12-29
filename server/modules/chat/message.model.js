import mongoose from "mongoose";
import { visibleReactions } from "./reactions.js";

const QUOTE_LENGTH = 200;

// What is needed of the message a reply refers to, see toQuote
export const QUOTED = {
  path: "replyTo",
  select:
    "sender type content contentForRecipient isDeleted hiddenFor deletedFor",
};

// Only messages this user can see
export const visibleTo = (userId) => ({
  hiddenFor: { $ne: userId },
  deletedFor: { $ne: userId },
});

export const canSee = ({ hiddenFor, deletedFor }, userId) =>
  ![...hiddenFor, ...deletedFor].some((id) => id.equals(userId));

const messageSchema = new mongoose.Schema(
  {
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Sender is required"],
    },
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Recipient is required"],
    },
    content: {
      type: String,
      required: [true, "Message content is required"],
      trim: true,
      maxlength: [1000, "Message cannot exceed 1000 characters"],
    },
    type: {
      type: String,
      enum: ["text", "image", "file", "voice", "gif", "system"],
      default: "text",
    },
    // For file attachments
    attachment: {
      filename: String,
      originalName: String,
      mimeType: String,
      size: Number,
      url: { type: String, maxlength: [500, "This file cannot be sent"] },
      publicId: String,
      caption: String,
      duration: Number, // Voice messages, in seconds
      width: Number, // GIFs, in pixels
      height: Number,
    },
    // Chosen by the sender's app, so that retrying cannot send a message twice
    clientId: {
      type: String,
      maxlength: 64,
    },
    // Message status
    status: {
      type: String,
      enum: ["sent", "delivered", "read"],
      default: "sent",
    },
    readAt: {
      type: Date,
    },
    deliveredAt: {
      type: Date,
    },
    // For system messages (user joined, left, etc.)
    systemData: {
      type: Object,
    },
    // Message metadata
    editedAt: {
      type: Date,
    },
    isEdited: {
      type: Boolean,
      default: false,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
    },
    // The message this one replies to
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
    },
    // What the recipient keeps seeing if the message was edited while they had
    // blocked the sender. Must not leave the server.
    contentForRecipient: String,
    editedAtForRecipient: Date,
    // Users who deleted this message for themselves. Must not leave the server.
    deletedFor: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    // Users who never get to see this message, because they had blocked the
    // sender when it was sent. Must not leave the server.
    hiddenFor: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    // The reaction of each user by their id, see reactions.js. Must not leave the
    // server like this.
    reactions: Object,
    // How far the recipient got with this message where the sender must not
    // know, see receipts.service.js. The sender keeps seeing `status`. Must not
    // leave the server.
    hiddenStatus: {
      type: String,
      enum: ["delivered", "read"],
    },
  },
  {
    timestamps: true,
  },
);

// Indexes for efficient queries
messageSchema.index({ sender: 1, recipient: 1, createdAt: -1 });
messageSchema.index({ createdAt: -1 });
messageSchema.index({ status: 1 });
messageSchema.index({ recipient: 1, status: 1 });
messageSchema.index(
  { sender: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: "string" } } },
);

// Virtual for conversation participants
messageSchema.virtual("participants").get(function () {
  return [this.sender, this.recipient].sort();
});

// Instance methods
messageSchema.methods.toJSON = function () {
  const message = this;
  const messageObject = message.toObject();

  // Convert _id to id for frontend compatibility
  messageObject.id = messageObject._id;
  delete messageObject._id;

  // Convert populated user _ids to id as well
  if (message.populated("sender") && messageObject.sender) {
    messageObject.sender.id = messageObject.sender._id;
    delete messageObject.sender._id;
  }
  if (message.populated("recipient") && messageObject.recipient) {
    messageObject.recipient.id = messageObject.recipient._id;
    delete messageObject.recipient._id;
  }

  delete messageObject.hiddenFor;
  delete messageObject.hiddenStatus;
  delete messageObject.contentForRecipient;
  delete messageObject.editedAtForRecipient;
  delete messageObject.deletedFor;
  delete messageObject.replyTo; // See toJSONFor
  delete messageObject.reactions;
  delete messageObject.__v;
  return messageObject;
};

// Only the sender may see how far a message got. The recipient could tell from
// it that the sender blocked them or turned off read receipts.
const removeProgress = (message) => {
  delete message.status;
  delete message.deliveredAt;
  delete message.readAt;
  delete message.updatedAt;
  return message;
};

// An edit the recipient must not know about
const undoHiddenEdit = (
  message,
  { contentForRecipient, editedAtForRecipient },
) => {
  if (contentForRecipient === undefined) return message;
  message.content = contentForRecipient;
  message.isEdited = Boolean(editedAtForRecipient);
  message.editedAt = editedAtForRecipient;
  return message;
};

// The start of the message a reply refers to, as this user may see it
const toQuote = (original, userId) => {
  if (!original) return undefined;
  if (original.isDeleted || !canSee(original, userId))
    return { id: original.id, isDeleted: true };
  const isOwn = original.sender.equals(userId);
  const content =
    (isOwn ? undefined : original.contentForRecipient) ?? original.content;
  return {
    id: original.id,
    senderId: original.sender.toString(),
    type: original.type,
    content: [...content].slice(0, QUOTE_LENGTH).join(""),
  };
};

// Populate QUOTED first
messageSchema.methods.toJSONFor = function (userId) {
  const sender = this.sender?._id ?? this.sender;
  const message = this.toJSON();
  message.replyTo = toQuote(this.replyTo, userId);
  message.reactions = visibleReactions(this, userId);
  return sender?.toString() === userId
    ? message
    : undoHiddenEdit(removeProgress(message), this);
};

// Static methods
// The conversation as seen by `userId`, newest messages first. Pass the oldest message already loaded as `before`
// to get the ones sent earlier.
messageSchema.statics.getConversation = function (
  userId,
  partnerId,
  options = {},
) {
  const { limit = 50, before = null } = options;

  const query = {
    $or: [
      { sender: userId, recipient: partnerId },
      { sender: partnerId, recipient: userId },
    ],
    ...visibleTo(userId),
  };

  if (before) {
    // The id separates messages sent in the same millisecond
    query.$and = [
      {
        $or: [
          { createdAt: { $lt: before.createdAt } },
          { createdAt: before.createdAt, _id: { $lt: before._id } },
        ],
      },
    ];
  }

  return this.find(query)
    .populate("sender", "username avatar")
    .populate("recipient", "username avatar")
    .populate(QUOTED)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit);
};

messageSchema.statics.getRecentConversations = async function (
  userId,
  limit = 20,
) {
  const conversations = await this.aggregate([
    {
      $match: {
        $or: [
          { sender: new mongoose.Types.ObjectId(userId) },
          { recipient: new mongoose.Types.ObjectId(userId) },
        ],
        ...visibleTo(new mongoose.Types.ObjectId(userId)),
      },
    },
    {
      $sort: { createdAt: -1, _id: -1 },
    },
    {
      $group: {
        _id: {
          $cond: [
            { $eq: ["$sender", new mongoose.Types.ObjectId(userId)] },
            "$recipient",
            "$sender",
          ],
        },
        lastMessage: { $first: "$$ROOT" },
        unreadCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$recipient", new mongoose.Types.ObjectId(userId)] },
                  { $ne: ["$status", "read"] },
                  { $ne: ["$hiddenStatus", "read"] },
                  { $ne: ["$isDeleted", true] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
    {
      $lookup: {
        from: "users",
        localField: "_id",
        foreignField: "_id",
        // Aggregation bypasses User.toJSON, so list public fields explicitly
        pipeline: [
          {
            $project: {
              id: "$_id",
              username: 1,
              avatar: 1,
              isOnline: 1,
              lastSeen: 1,
            },
          },
        ],
        as: "user",
      },
    },
    {
      $unwind: "$user",
    },
    {
      $sort: { "lastMessage.createdAt": -1 },
    },
    {
      $limit: limit,
    },
    {
      $unset: [
        "lastMessage.hiddenFor",
        "lastMessage.deletedFor",
        "lastMessage.hiddenStatus",
        "lastMessage.reactions",
      ],
    },
  ]);

  for (const { lastMessage } of conversations) {
    const { contentForRecipient, editedAtForRecipient } = lastMessage;
    delete lastMessage.contentForRecipient;
    delete lastMessage.editedAtForRecipient;
    if (lastMessage.sender.toString() !== userId) {
      undoHiddenEdit(removeProgress(lastMessage), {
        contentForRecipient,
        editedAtForRecipient,
      });
    }
  }
  return conversations;
};

messageSchema.statics.getUnreadCount = async function (
  userId,
  exceptSenders = [],
) {
  return this.countDocuments({
    recipient: userId,
    sender: { $nin: exceptSenders },
    status: { $ne: "read" },
    hiddenStatus: { $ne: "read" },
    isDeleted: false,
    ...visibleTo(userId),
  });
};

const Message = mongoose.model("Message", messageSchema);

export default Message;
