import { ZodError } from "zod";
import Block from "../block/block.model.js";
import Contact from "../contact/contact.model.js";
import { notifyDevices } from "../push/push.service.js";
import { isValidId } from "../shared/validate.js";
import User from "../user/user.model.js";
import { uploadAvatar } from "../../service/cloudinary.service.js";
import Group, { MAX_MEMBERS } from "./group.model.js";
import {
  addMembersSchema,
  createGroupSchema,
  renameGroupSchema,
} from "./group.schema.js";
import {
  describeGroups,
  eraseEmptyGroups,
  eraseUnusedPhotos,
  notePhotos,
  removeMember as takeOut,
  toGroupMessage,
} from "./group.service.js";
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
    if (!res.headersSent) res.status(500).json({ error: message });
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

// Not if the user is no longer in it
const findCreated = (req, clientId) =>
  clientId
    ? Group.findOne({
        createdBy: req.user._id,
        clientId,
        "members.user": req.user._id,
      })
    : null;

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

// Answers the request if the user may not add all of these people
const refuseMembers = async (req, res, userIds) => {
  const [contacts, blocked, blockers] = await Promise.all([
    Contact.partnersOf(req.user.id),
    Block.blockedBy(req.user.id),
    Block.blockersOf(req.user.id),
  ]);
  // The same answer in all cases, so that it does not say who blocked the user
  const refused = userIds.filter(
    (id) =>
      !contacts.includes(id) || blocked.includes(id) || blockers.includes(id),
  );
  if (refused.length === 0) return false;
  res.status(403).json({
    error: "Some of these people cannot be added to a group by you",
    refused,
  });
  return true;
};

const tellAdded = (io, group, userIds, by) => {
  io.to(userIds).emit("groups-changed", {
    added: { id: group.id, name: group.name, by },
  });
  for (const userId of userIds) {
    notifyDevices(
      io,
      userId,
      {
        type: "group",
        title: group.name,
        body: `${by} added you to this group`,
        tag: `group-${group.id}`,
        url: `/group?id=${group.id}`,
      },
      { ttl: 7 * DAY, topic: `g-${group.id}` },
    );
  }
};

export const createGroup = handle(async (req, res) => {
  const { name, memberIds, clientId } = createGroupSchema.parse(req.body ?? {});
  const others = [...new Set(memberIds)].filter((id) => id !== req.user.id);
  if (others.length === 0) {
    return res.status(400).json({ error: "Choose at least one person" });
  }
  if (await refuseMembers(req, res, others)) return;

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
    const created = await findCreated(req, clientId);
    if (created) return respond(req, res, 200, created);
    return res.status(409).json({ error: "This group was already created" });
  }
  await respond(req, res, 201, group);

  const io = req.app.get("io");
  io.to(req.user.id).emit("groups-changed", {});
  tellAdded(io, group, others, req.user.username);
}, "The group could not be created");

const NOT_A_MEMBER = "You are not in this group";
const NOT_AN_ADMIN = "Only admins can do this";

const adminOf = (groupId, userId) => ({
  _id: groupId,
  members: { $elemMatch: { user: userId, isAdmin: true } },
});

// The group from the address, if the user is in it, or an admin of it. Answers
// the request if not.
const findGroup = async (req, res, { asAdmin = false } = {}) => {
  const { groupId } = req.params;
  const group =
    isValidId(groupId) && (await Group.findFor(req.user._id, groupId));
  if (!group) {
    res.status(404).json({ error: NOT_A_MEMBER });
    return null;
  }
  if (asAdmin && !group.memberOf(req.user._id).isAdmin) {
    res.status(403).json({ error: NOT_AN_ADMIN });
    return null;
  }
  return group;
};

const CHANGE_FAILED = "The group could not be changed";
const MAX_ATTEMPTS = 5;

export const addMembers = handle(async (req, res) => {
  const { memberIds } = addMembersSchema.parse(req.body ?? {});
  const io = req.app.get("io");
  // Again if someone else changed the group in the same moment
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const group = await findGroup(req, res, { asAdmin: true });
    if (!group) return;
    const added = [...new Set(memberIds)].filter((id) => !group.memberOf(id));
    if (added.length === 0) return respond(req, res, 200, group);
    if (await refuseMembers(req, res, added)) return;
    if (group.members.length + added.length > MAX_MEMBERS) {
      return res
        .status(400)
        .json({ error: `A group can have up to ${MAX_MEMBERS} people` });
    }
    const joinedAt = new Date();
    const changed = await Group.findOneAndUpdate(
      {
        $and: [
          adminOf(group._id, req.user._id),
          { "members.user": { $nin: added } },
        ],
        members: { $size: group.members.length },
      },
      {
        $push: {
          members: { $each: added.map((user) => ({ user, joinedAt })) },
        },
      },
      { new: true },
    );
    if (!changed) continue;
    // Someone who is back starts like a new member
    await User.updateMany(
      { _id: { $in: added } },
      { $pull: { muted: group._id } },
      { timestamps: false },
    );
    await respond(req, res, 200, changed);
    io.to(group.memberIds()).emit("groups-changed", {});
    tellAdded(io, changed, added, req.user.username);
    return;
  }
  res.status(409).json({ error: "The group just changed. Please try again." });
}, CHANGE_FAILED);

// Changes the name or photo, unless the user is no longer an admin. Resolves to
// the group as it was before.
const change = (req, group, update) =>
  Group.findOneAndUpdate(adminOf(group._id, req.user._id), update, {
    new: false,
  }).select("+avatarPublicId");

const respondChanged = async (req, res, group) => {
  const changed = await Group.findFor(req.user._id, group._id);
  // Removed in the same moment
  if (!changed) return res.status(404).json({ error: NOT_A_MEMBER });
  await respond(req, res, 200, changed);
  tellChanged(req.app.get("io"), changed, []);
};

export const renameGroup = handle(async (req, res) => {
  const { name } = renameGroupSchema.parse(req.body ?? {});
  const group = await findGroup(req, res, { asAdmin: true });
  if (!group) return;
  if (group.name === name) return respond(req, res, 200, group);
  if (!(await change(req, group, { $set: { name } }))) {
    return res.status(403).json({ error: NOT_AN_ADMIN });
  }
  await respondChanged(req, res, group);
}, "The name could not be changed");

// Before the upload, so that others cannot store anything
export const requireAdmin = (req, res, next) =>
  handle(async () => {
    if (await findGroup(req, res, { asAdmin: true })) next();
  }, CHANGE_FAILED)(req, res);

// Also when it is unclear whether a change was saved: photos in use stay
const eraseUnused = (publicIds) =>
  eraseUnusedPhotos({ publicId: { $in: publicIds.filter(Boolean) } }).catch(
    (error) =>
      console.error("Group photos could not be checked:", error.message),
  );

const getPhotoId = async (groupId) =>
  (await Group.findById(groupId, "avatarPublicId"))?.avatarPublicId;

export const setPhoto = async (req, res) => {
  const photoIds = [];
  try {
    const photo = await uploadAvatar(req.file);
    // Cloudinary can answer an error without saying so
    if (!photo?.secure_url || !photo.public_id) {
      throw new Error("Cloudinary returned no photo address");
    }
    const group = { _id: req.params.groupId };
    photoIds.push(photo.public_id);
    await notePhotos(photoIds);
    photoIds.push(await getPhotoId(group._id));
    await notePhotos(photoIds);
    const before = await change(req, group, {
      $set: { avatar: photo.secure_url, avatarPublicId: photo.public_id },
    });
    if (!before) return res.status(403).json({ error: NOT_AN_ADMIN });
    // Another admin may have changed it in between
    photoIds.push(before.avatarPublicId);
    await notePhotos(photoIds);
    await respondChanged(req, res, group);
  } catch (error) {
    // Never log the whole error: Cloudinary adds our key and secret to it
    console.error("Group photo error:", error.message ?? error.error?.message);
    if (res.headersSent) return;
    res.status(500).json({ error: "The photo could not be uploaded" });
  } finally {
    eraseUnused(photoIds);
  }
};

export const removePhoto = handle(async (req, res) => {
  const group = await findGroup(req, res, { asAdmin: true });
  if (!group) return;
  if (!group.avatar) return respond(req, res, 200, group);
  const photoIds = [await getPhotoId(group._id)];
  await notePhotos(photoIds);
  try {
    const before = await change(req, group, {
      $unset: { avatar: 1, avatarPublicId: 1 },
    });
    if (!before) return res.status(403).json({ error: NOT_AN_ADMIN });
    // Another admin may have changed it in between
    photoIds.push(before.avatarPublicId);
    await notePhotos(photoIds);
    await respondChanged(req, res, group);
  } finally {
    eraseUnused(photoIds);
  }
}, "The photo could not be removed");

const getUserId = (req, res) => {
  const userId = req.params.userId.toLowerCase();
  if (isValidId(userId)) return userId;
  res.status(400).json({ error: "Invalid user id" });
  return null;
};

// An admin takes someone out, or a member leaves
export const removeMember = handle(async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;
  const isLeaving = userId === req.user.id;
  // Left before, and the answer got lost
  if (isLeaving) {
    const { groupId } = req.params;
    const isMember =
      isValidId(groupId) && (await Group.findFor(req.user._id, groupId));
    if (!isMember) return res.json({ ok: true });
  }
  const group = await findGroup(req, res, { asAdmin: !isLeaving });
  if (!group) return;
  const member = group.memberOf(userId);
  if (!member) return res.json({ ok: true }); // Removed by someone else
  const changed = await takeOut(
    isLeaving
      ? { _id: group._id, "members.user": member.user }
      : adminOf(group._id, req.user._id),
    member.user,
  );
  if (!changed && !isLeaving) {
    return res.status(403).json({ error: NOT_AN_ADMIN });
  }
  res.json({ ok: true });
  if (!changed) return;

  const io = req.app.get("io");
  io.to(userId).emit(
    "groups-changed",
    isLeaving
      ? {}
      : { removed: { id: group.id, name: group.name, by: req.user.username } },
  );
  if (changed.members.length === 0) {
    await eraseEmptyGroups();
    return;
  }
  // The group got another admin
  const newAdmins = changed.members
    .filter(({ user, isAdmin }) => isAdmin && !group.memberOf(user)?.isAdmin)
    .map(({ user }) => user.toString());
  tellChanged(io, changed, isLeaving ? newAdmins : []);
}, CHANGE_FAILED);

// Every member, and those who are an admin from now on
const tellChanged = (io, group, newAdmins) => {
  io.to(group.memberIds()).except(newAdmins).emit("groups-changed", {});
  if (newAdmins.length > 0) {
    io.to(newAdmins).emit("groups-changed", {
      madeAdmin: { id: group.id, name: group.name },
    });
  }
};

const setAdmin = (isAdmin) =>
  handle(async (req, res) => {
    const userId = getUserId(req, res);
    if (!userId) return;
    // So that a group never ends up without an admin
    if (userId === req.user.id) {
      return res
        .status(400)
        .json({ error: "Another admin can change this for you" });
    }
    const group = await findGroup(req, res, { asAdmin: true });
    if (!group) return;
    const member = group.memberOf(userId);
    if (!member) {
      return res.status(404).json({ error: "This person is not in the group" });
    }
    if (member.isAdmin === isAdmin) return respond(req, res, 200, group);
    const changed = await Group.findOneAndUpdate(
      { $and: [adminOf(group._id, req.user._id), { "members.user": userId }] },
      { $set: { "members.$[member].isAdmin": isAdmin } },
      { new: true, arrayFilters: [{ "member.user": member.user }] },
    );
    if (!changed) return res.status(403).json({ error: NOT_AN_ADMIN });
    await respond(req, res, 200, changed);
    tellChanged(req.app.get("io"), changed, isAdmin ? [userId] : []);
  }, CHANGE_FAILED);

export const makeAdmin = setAdmin(true);
export const dismissAdmin = setAdmin(false);

// Oldest first. ?before=<message id> returns earlier ones.
export const getMessages = handle(async (req, res) => {
  const group = await findGroup(req, res);
  if (!group) return;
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
        createdAt: { $gte: member.joinedAt }, // Even if deleted meanwhile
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
      .map((message) => toGroupMessage(message, message.sender, member)),
  );
}, "Failed to fetch messages");
