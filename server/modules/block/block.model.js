import mongoose from "mongoose";

// One person who blocked another. The blocked person is never told.
const blockSchema = new mongoose.Schema(
  {
    blocker: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    blocked: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

blockSchema.index({ blocker: 1, blocked: 1 }, { unique: true });

// Who of these two blocked the other
blockSchema.statics.between = async function (userId, partnerId) {
  const blocks = await this.find({
    $or: [
      { blocker: userId, blocked: partnerId },
      { blocker: partnerId, blocked: userId },
    ],
  });
  return {
    byUser: blocks.some((block) => block.blocker.equals(userId)),
    byPartner: blocks.some((block) => block.blocked.equals(userId)),
  };
};

// Ids of the people this user blocked
blockSchema.statics.blockedBy = async function (userId) {
  const blocks = await this.find({ blocker: userId });
  return blocks.map((block) => block.blocked.toString());
};

// Ids of the people who blocked this user
blockSchema.statics.blockersOf = async function (userId) {
  const blocks = await this.find({ blocked: userId });
  return blocks.map((block) => block.blocker.toString());
};

export default mongoose.model("Block", blockSchema);
