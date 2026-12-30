import { ZodError } from "zod";
import Block from "../block/block.model.js";
import Contact from "../contact/contact.model.js";
import { notifyDevices } from "../push/push.service.js";
import { isValidId } from "../shared/validate.js";
import Group from "./group.model.js";
import { createGroupSchema } from "./group.schema.js";
import { describeGroups, toGroupMessage } from "./group.service.js";
import GroupMessage from "./groupMessage.model.js";

const DAY = 24 * 60 * 60;
const MAX_PAGE_SIZE = 100;

const handle = (action, message) => async (req, res) => {
  try {
    await action(req, res);
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ error: error.issues[0].message });
    }
    console.error(`${message}:`, error);
    res.status(500).json({ error: message });
  }
};

const respond = async (req, res, status, group) => {
  const [described] = await describeGroups([group], req.user.id);
  res.status(status).json(described);
};

export const getGroups = handle(async (req, res) => {
  const groups = await Group.find({ "members.user": req.user._id });
  res.json(await describeGroups(groups, req.user.id));
}, "Failed to fetch groups");

const findCreated = (req, clientId) =>
  clientId ? Group.findOne({ createdBy: req.user._id, clientId }) : null;

// Before the limit of new groups: created by an earlier attempt whose answer
// got lost
export const returnCreated = (req, res, next) =>
  handle(async () => {
    const { clientId } = req.body ?? {};
    const created =
      typeof clientId === "string" && (await findCreated(req, clientId));
    if (created) await respond(req, res, 200, created);
    else next();
  }, "The group could not be created")(req, res);

export const createGroup = handle(async (req, res) => {
  const { name, memberIds, clientId } = createGroupSchema.parse(req.body ?? {});
  const others = [...new Set(memberIds)].filter((id) => id !== req.user.id);
  if (others.length === 0) {
    return res.status(400).json({ error: "Choose at least one person" });
  }
  const [contacts, blocked, blockers] = await Promise.all([
    Contact.partnersOf(req.user.id),
    Block.blockedBy(req.user.id),
    Block.blockersOf(req.user.id),
  ]);
  // The same answer in all cases, so that it does not say who blocked the user
  const refused = others.filter(
    (id) =>
      !contacts.includes(id) || blocked.includes(id) || blockers.includes(id),
  );
  if (refused.length > 0) {
    return res.status(403).json({
      error: "Some of these people cannot be added to a group by you",
      refused,
    });
  }

  const joinedAt = new Date();
  let group;
  try {
    group = await Group.create({
      name,
      createdBy: req.user._id,
      clientId: clientId || undefined,
      members: [
        { user: req.user._id, isAdmin: true, joinedAt },
        ...others.map((user) => ({ user, joinedAt })),
      ],
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    // By another attempt in the same moment
    return respond(req, res, 200, await findCreated(req, clientId));
  }
  await respond(req, res, 201, group);

  const io = req.app.get("io");
  io.to(req.user.id).emit("groups-changed", {});
  io.to(others).emit("groups-changed", {
    added: { id: group.id, name, by: req.user.username },
  });
  for (const userId of others) {
    notifyDevices(
      io,
      userId,
      {
        type: "group",
        title: name,
        body: `${req.user.username} added you to this group`,
        tag: `group-${group.id}`,
        url: `/group?id=${group.id}`,
      },
      { ttl: 7 * DAY, topic: `g-${group.id}` },
    );
  }
}, "The group could not be created");

// Oldest first. ?before=<message id> returns earlier ones.
export const getMessages = handle(async (req, res) => {
  const { groupId } = req.params;
  const group =
    isValidId(groupId) && (await Group.findFor(req.user._id, groupId));
  if (!group) {
    return res.status(404).json({ error: "You are not in this group" });
  }
  const member = group.memberOf(req.user._id);
  const requested = Number.parseInt(req.query.limit, 10) || 50;
  const limit = Math.min(Math.max(requested, 1), MAX_PAGE_SIZE);

  let before;
  if (req.query.before !== undefined) {
    before =
      isValidId(req.query.before) &&
      (await GroupMessage.findOne({
        _id: req.query.before,
        group: group._id,
        createdAt: { $gte: member.joinedAt },
      }));
    if (!before) return res.status(400).json({ error: "Invalid message id" });
  }

  const messages = await GroupMessage.getHistory(group._id, member, {
    limit,
    before,
  });
  res.json(
    messages
      .reverse()
      // Someone may just have deleted their account
      .filter((message) => message.sender)
      .map((message) => toGroupMessage(message, message.sender)),
  );
}, "Failed to fetch messages");
