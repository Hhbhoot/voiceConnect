import mongoose from "mongoose";

export const MAX_MEMBERS = 50; // Same limit as in the app
export const MAX_NAME_LENGTH = 50;

const user = { type: mongoose.Schema.Types.ObjectId, ref: "User" };

// A place among the messages. The id separates messages sent in the same
// millisecond. Compared as a whole: the order of the fields counts.
const position = { at: Date, message: mongoose.Schema.Types.ObjectId };

const memberSchema = new mongoose.Schema(
  {
    user: { ...user, required: true },
    isAdmin: { type: Boolean, default: false },
    // Members do not see what was written before
    joinedAt: { type: Date, required: true },
    // The newest message this member has seen
    lastRead: position,
  },
  { _id: false },
);

const groupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, maxlength: MAX_NAME_LENGTH },
    avatar: String, // The address of the group's photo
    // Where it is stored, to delete it when it is replaced
    avatarPublicId: { type: String, select: false },
    createdBy: { ...user, required: true },
    members: [memberSchema],
    // Everyone left. Erased soon, with its messages.
    isEmpty: Boolean,
    // Chosen by the creator's app, so that retrying cannot create a group twice
    clientId: { type: String, maxlength: 64 },
  },
  { timestamps: true },
);

groupSchema.index({ "members.user": 1 });
groupSchema.index({ avatarPublicId: 1 }, { sparse: true });
groupSchema.index(
  { isEmpty: 1 },
  { partialFilterExpression: { isEmpty: true } },
);
groupSchema.index(
  { createdBy: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: "string" } } },
);

groupSchema.methods.memberOf = function (userId) {
  return this.members.find((member) => member.user.equals(userId));
};

groupSchema.methods.memberIds = function () {
  return this.members.map((member) => member.user.toString());
};

// The group, only if this user is in it
groupSchema.statics.findFor = function (userId, groupId) {
  return this.findOne({ _id: groupId, "members.user": userId });
};

// Ids of everyone else in the groups of this user
groupSchema.statics.partnersOf = async function (userId) {
  const members = await this.distinct("members.user", {
    "members.user": userId,
  });
  return members.map(String).filter((id) => id !== String(userId));
};

// One entry per group of this user, or only for these groups, by its id: the
// newest message they can see and how many they have not read
groupSchema.statics.getActivity = async function (userId, groupIds) {
  const id = new mongoose.Types.ObjectId(userId);
  const ofGroup = { $eq: ["$group", "$$group"] };
  const activity = await this.aggregate([
    {
      $match: {
        "members.user": id,
        ...(groupIds && { _id: { $in: groupIds } }),
      },
    },
    { $unwind: "$members" },
    { $match: { "members.user": id } },
    {
      $lookup: {
        from: "groupmessages",
        let: { group: "$_id", joinedAt: "$members.joinedAt" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [ofGroup, { $gte: ["$createdAt", "$$joinedAt"] }],
              },
              deletedFor: { $ne: id },
            },
          },
          { $sort: { createdAt: -1, _id: -1 } },
          { $limit: 1 },
        ],
        as: "last",
      },
    },
    {
      $lookup: {
        from: "groupmessages",
        let: {
          group: "$_id",
          joinedAt: "$members.joinedAt",
          readAt: { $ifNull: ["$members.lastRead.at", new Date(0)] },
          readId: "$members.lastRead.message",
        },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  ofGroup,
                  { $gte: ["$createdAt", "$$joinedAt"] },
                  { $gte: ["$createdAt", "$$readAt"] },
                  {
                    $or: [
                      { $gt: ["$createdAt", "$$readAt"] },
                      { $gt: ["$_id", "$$readId"] },
                    ],
                  },
                  { $ne: ["$sender", id] },
                ],
              },
              isDeleted: { $ne: true },
              deletedFor: { $ne: id },
            },
          },
          { $count: "count" },
        ],
        as: "unread",
      },
    },
    {
      $project: {
        lastMessage: { $first: "$last" },
        unreadCount: { $ifNull: [{ $first: "$unread.count" }, 0] },
      },
    },
  ]);
  return new Map(activity.map((entry) => [entry._id.toString(), entry]));
};

groupSchema.statics.getUnreadCount = async function (userId, exceptGroups) {
  const activity = await this.getActivity(userId);
  return [...activity.values()]
    .filter(({ _id }) => !exceptGroups.includes(_id.toString()))
    .reduce((sum, { unreadCount }) => sum + unreadCount, 0);
};

export default mongoose.model("Group", groupSchema);
