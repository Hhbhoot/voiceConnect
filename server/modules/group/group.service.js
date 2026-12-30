import { fromAttachment } from "../chat/attachment.js";
import User from "../user/user.model.js";
import Group, { MAX_MEMBERS } from "./group.model.js";
import GroupMessage from "./groupMessage.model.js";

// The message as every member may see it. `sender` is the person who wrote it.
export const toGroupMessage = (message, sender) => ({
  id: String(message._id),
  clientId: message.clientId,
  groupId: String(message.group),
  senderId: String(sender?._id ?? message.sender),
  senderName: sender?.username,
  senderAvatar: sender?.avatar,
  content: message.content,
  timestamp: message.createdAt,
  type: message.type,
  ...fromAttachment(message.type, message.attachment),
});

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

// For a deleted account: takes the person out of all groups and erases what they
// wrote there. A group always keeps an admin: without one, the member who is
// there longest. Safe to repeat, also after it was interrupted.
export const leaveAllGroups = async (user) => {
  const others = {
    $filter: { input: "$members", cond: { $ne: ["$$this.user", user] } },
  };
  const first = {
    $mergeObjects: [{ $first: "$members" }, { isAdmin: true }],
  };
  await Group.updateMany(
    { "members.user": user },
    [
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
        },
      },
    ],
    { updatePipeline: true },
  );
  await GroupMessage.deleteMany({ sender: user });

  const empty = await Group.distinct("_id", { members: { $size: 0 } });
  await GroupMessage.deleteMany({ group: { $in: empty } });
  await Group.deleteMany({ _id: { $in: empty } });
};
