import mongoose from "mongoose";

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
      enum: ["text", "image", "file", "voice", "system"],
      default: "text",
    },
    // For file attachments
    attachment: {
      filename: String,
      originalName: String,
      mimeType: String,
      size: Number,
      url: String,
      publicId: String,
      caption: String,
      duration: Number, // Voice messages, in seconds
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
      default: Date.now,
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
    // Users who never get to see this message, because they had blocked the
    // sender when it was sent. Must not leave the server.
    hiddenFor: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    // How far the recipient got with this message while the sender had
    // blocked them. The sender keeps seeing `status`. Must not leave the server.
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
  if (messageObject.sender && messageObject.sender._id) {
    messageObject.sender.id = messageObject.sender._id;
    delete messageObject.sender._id;
  }
  if (messageObject.recipient && messageObject.recipient._id) {
    messageObject.recipient.id = messageObject.recipient._id;
    delete messageObject.recipient._id;
  }

  delete messageObject.hiddenFor;
  delete messageObject.hiddenStatus;
  delete messageObject.__v;
  return messageObject;
};

messageSchema.methods.markAsRead = async function () {
  if (this.status !== "read") {
    this.status = "read";
    this.readAt = new Date();
    await this.save();
  }
};

messageSchema.methods.markAsDelivered = async function () {
  if (this.status === "sent") {
    this.status = "delivered";
    this.deliveredAt = new Date();
    await this.save();
  }
};

messageSchema.methods.softDelete = async function () {
  this.isDeleted = true;
  this.deletedAt = new Date();
  await this.save();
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
    isDeleted: false,
    hiddenFor: { $ne: userId },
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
        isDeleted: false,
        hiddenFor: { $ne: new mongoose.Types.ObjectId(userId) },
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
      $unset: ["lastMessage.hiddenFor", "lastMessage.hiddenStatus"],
    },
  ]);

  return conversations;
};

// Marks the messages of `partnerId` to `userId` as read. When the partner has
// blocked the user, or the user got the message during such a block, the read
// is kept in `hiddenStatus`, so the partner never sees it.
messageSchema.statics.markConversationAsRead = async function (
  userId,
  partnerId,
  { blockedBySender = false } = {},
) {
  const unread = {
    sender: partnerId,
    recipient: userId,
    status: { $ne: "read" },
    hiddenStatus: { $ne: "read" },
    hiddenFor: { $ne: userId },
  };
  if (blockedBySender) {
    await this.updateMany(unread, { $set: { hiddenStatus: "read" } });
    return;
  }
  await this.updateMany(
    { ...unread, hiddenStatus: "delivered" },
    { $set: { hiddenStatus: "read" } },
  );
  await this.updateMany(
    { ...unread, hiddenStatus: { $exists: false } },
    {
      $set: {
        status: "read",
        readAt: new Date(),
      },
    },
  );
};

messageSchema.statics.getUnreadCount = async function (userId) {
  return this.countDocuments({
    recipient: userId,
    status: { $ne: "read" },
    hiddenStatus: { $ne: "read" },
    isDeleted: false,
    hiddenFor: { $ne: userId },
  });
};

const Message = mongoose.model("Message", messageSchema);

export default Message;
