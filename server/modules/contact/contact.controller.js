import Contact, { pairOf } from "./contact.model.js";
import Block from "../block/block.model.js";
import Message, { visibleTo } from "../chat/message.model.js";
import User from "../user/user.model.js";
import { endCallBetween } from "../call/call.socket.js";
import { notifyDevices } from "../push/push.service.js";

const DAY = 24 * 60 * 60;
const MAX_RESULTS = 20;

const toPerson = ({ id, username, avatar }) => ({ id, username, avatar });

const handle = (action, message) => async (req, res) => {
  try {
    await action(req, res);
  } catch (error) {
    console.error(`${message}:`, error);
    res.status(500).json({ error: message });
  }
};

// Requests that wait for an answer, newest first
export const getRequests = handle(async (req, res) => {
  const [requests, blocked] = await Promise.all([
    Contact.find({
      $or: [{ requester: req.user._id }, { recipient: req.user._id }],
      status: { $ne: "accepted" },
      withdrawn: false,
    })
      .sort({ createdAt: -1 })
      .populate("requester recipient", "username avatar"),
    Block.blockedBy(req.user.id),
  ]);
  const people = (relation, side) =>
    requests
      // One of them may just have deleted their account
      .filter(({ requester, recipient }) => requester && recipient)
      .filter((request) => request.relationFor(req.user._id) === relation)
      .map((request) => request[side])
      .filter((person) => person && !blocked.includes(person.id))
      .map(toPerson);
  res.json({
    incoming: people("incoming", "requester"),
    outgoing: people("outgoing", "recipient"),
  });
}, "Failed to fetch contact requests");

// ?q=<part of a username>. Names that start with it come first.
export const search = handle(async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (query.length < 2 || query.length > 30 || query.includes("\0")) {
    return res.status(400).json({ error: "Write 2 to 30 characters" });
  }
  const text = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const excluded = [req.user.id, ...(await Block.blockedBy(req.user.id))];
  const find = (pattern, others, limit) =>
    User.find(
      { username: new RegExp(pattern, "i"), _id: { $nin: others } },
      "username avatar",
    )
      .collation({ locale: "en", strength: 2 })
      .sort({ username: 1 })
      .limit(limit);

  const users = await find(`^${text}`, excluded, MAX_RESULTS);
  if (users.length < MAX_RESULTS) {
    const others = [...excluded, ...users.map((user) => user.id)];
    users.push(...(await find(text, others, MAX_RESULTS - users.length)));
  }

  const contacts = await Contact.find({
    pair: { $in: users.map((user) => pairOf(req.user.id, user.id)) },
  });
  const byPair = new Map(contacts.map((contact) => [contact.pair, contact]));
  res.json(
    users.map((user) => ({
      ...toPerson(user),
      relation:
        byPair.get(pairOf(req.user.id, user.id))?.relationFor(req.user._id) ??
        "none",
    })),
  );
}, "Failed to search for people");

// Someone this user knows: from their contacts, a request or an old chat. Others
// are not found, as if they did not exist.
export const getPerson = handle(async (req, res) => {
  const partnerId = req.params.partnerId.toLowerCase();
  const [person, contact, hasChat] = await Promise.all([
    User.findById(partnerId, "username avatar"),
    Contact.findOne({ pair: pairOf(req.user.id, partnerId) }),
    Message.exists({
      $or: [
        { sender: req.user._id, recipient: partnerId },
        { sender: partnerId, recipient: req.user._id },
      ],
      ...visibleTo(req.user._id),
    }),
  ]);
  const relation = contact?.relationFor(req.user._id) ?? "none";
  if (!person || (relation === "none" && !hasChat)) {
    return res.status(404).json({ error: "This user no longer exists" });
  }
  res.json({ ...toPerson(person), relation });
}, "Failed to fetch this person");

// Saves that this user asks the other person. `news` is what that person is
// told: "accepted" if they had asked first, "request", or "changed" for a
// request they have been notified about before.
const ask = async (userId, partnerId) => {
  const pair = pairOf(userId, partnerId);
  // Again if the other person did something in the same moment
  for (let attempt = 0; attempt < 5; attempt++) {
    const answered = await Contact.findOneAndUpdate(
      {
        pair,
        requester: partnerId,
        status: { $ne: "accepted" },
        withdrawn: false,
      },
      { status: "accepted" },
    );
    if (answered) return { relation: "contact", news: "accepted" };

    const contact = await Contact.findOne({ pair });
    if (!contact) {
      try {
        await Contact.create({
          pair,
          requester: userId,
          recipient: partnerId,
        });
        return { relation: "outgoing", news: "request" };
      } catch (error) {
        if (error.code !== 11000) throw error;
        continue;
      }
    }
    if (contact.status === "accepted") return { relation: "contact" };

    const isOwn = contact.requester.equals(userId);
    if (isOwn && !contact.withdrawn) return { relation: "outgoing" };
    const isRepeated = isOwn && contact.status !== "removed";
    const { modifiedCount } = await Contact.updateOne(
      {
        _id: contact._id,
        requester: contact.requester,
        status: contact.status,
        withdrawn: true,
      },
      isRepeated
        ? { withdrawn: false }
        : {
            requester: userId,
            recipient: partnerId,
            status: "pending",
            withdrawn: false,
          },
    );
    if (modifiedCount === 0) continue;
    if (!isRepeated) return { relation: "outgoing", news: "request" };
    return {
      relation: "outgoing",
      news: contact.status === "pending" ? "changed" : undefined,
    };
  }
  throw new Error("The request keeps changing");
};

const NOTIFICATIONS = {
  request: "Wants to add you as a contact",
  accepted: "Accepted your contact request",
};

const tellPartner = (req, partnerId, news) => {
  const io = req.app.get("io");
  const body = NOTIFICATIONS[news];
  io.to(partnerId).emit(
    "contacts-changed",
    body ? { news, user: toPerson(req.user) } : {},
  );
  if (!body) return;
  notifyDevices(
    io,
    partnerId,
    {
      type: "contact",
      title: req.user.username,
      body,
      tag: `contact-${req.user.id}`,
      url: "/dashboard",
    },
    { ttl: 7 * DAY, topic: `c-${req.user.id}` },
  );
};

const tellSelf = (req) =>
  req.app.get("io").to(req.user.id).emit("contacts-changed", {});

// Answers the request if this user cannot have the other person as a contact
const findBlocks = async (req, res, partnerId) => {
  const blocks = await Block.between(req.user.id, partnerId);
  if (!blocks.byUser) return blocks;
  res
    .status(403)
    .json({ error: "You blocked this person. Unblock them first." });
};

export const requestContact = handle(async (req, res) => {
  const partnerId = req.params.partnerId.toLowerCase();
  if (partnerId === req.user.id) {
    return res.status(400).json({ error: "You cannot add yourself" });
  }
  if (!(await User.exists({ _id: partnerId }))) {
    return res.status(404).json({ error: "This user no longer exists" });
  }
  const blocks = await findBlocks(req, res, partnerId);
  if (!blocks) return;

  const { relation, news } = await ask(req.user.id, partnerId);
  tellSelf(req);
  // Someone who blocked this user sees the request once they unblock them
  if (news && !blocks.byPartner) tellPartner(req, partnerId, news);
  res.json({ relation });
}, "The request could not be sent");

export const acceptRequest = handle(async (req, res) => {
  const partnerId = req.params.partnerId.toLowerCase();
  const blocks = await findBlocks(req, res, partnerId);
  if (!blocks) return;

  const accepted = await Contact.findOneAndUpdate(
    {
      pair: pairOf(req.user.id, partnerId),
      requester: partnerId,
      status: "pending",
      withdrawn: false,
    },
    { status: "accepted" },
  );
  if (accepted) {
    if (!blocks.byPartner) tellPartner(req, partnerId, "accepted");
  } else if (!(await Contact.areContacts(req.user.id, partnerId))) {
    tellSelf(req);
    return res.status(404).json({ error: "This request was taken back" });
  }
  tellSelf(req);
  res.json({ relation: "contact" });
}, "The request could not be accepted");

// Also if it was taken back in the same moment: asking again does not undo it
export const declineRequest = handle(async (req, res) => {
  const partnerId = req.params.partnerId.toLowerCase();
  await Contact.updateOne(
    {
      pair: pairOf(req.user.id, partnerId),
      requester: partnerId,
      status: "pending",
    },
    { status: "declined" },
  );
  tellSelf(req);
  res.json({ relation: "none" });
}, "The request could not be declined");

export const withdrawRequest = handle(async (req, res) => {
  const partnerId = req.params.partnerId.toLowerCase();
  const withdrawn = await Contact.findOneAndUpdate(
    {
      pair: pairOf(req.user.id, partnerId),
      requester: req.user.id,
      status: { $ne: "accepted" },
      withdrawn: false,
    },
    { withdrawn: true },
  );
  if (withdrawn?.status === "pending") {
    const { byPartner } = await Block.between(req.user.id, partnerId);
    if (!byPartner) tellPartner(req, partnerId);
  }
  tellSelf(req);
  res.json({ relation: "none" });
}, "The request could not be taken back");

// Ends being contacts, for both. Their chat stays, but nobody can write in it.
export const removeContact = handle(async (req, res) => {
  const partnerId = req.params.partnerId.toLowerCase();
  const removed = await Contact.findOneAndUpdate(
    { pair: pairOf(req.user.id, partnerId), status: "accepted" },
    { status: "removed", withdrawn: true },
  );
  if (removed) {
    endCallBetween(req.app.get("io"), req.user.id, partnerId);
    // Without a notification. Not to someone who blocked this user: nothing
    // they do may reach that person.
    const { byPartner } = await Block.between(req.user.id, partnerId);
    if (!byPartner) tellPartner(req, partnerId);
  }
  tellSelf(req);
  res.json({ relation: "none" });
}, "The contact could not be removed");
