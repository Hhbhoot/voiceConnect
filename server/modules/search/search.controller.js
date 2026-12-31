import Message, { visibleTo } from "../chat/message.model.js";
import Group from "../group/group.model.js";
import GroupMessage, {
  visibleTo as visibleToMember,
} from "../group/groupMessage.model.js";
import { isValidId } from "../shared/validate.js";

const PAGE_SIZE = 30;
const MAX_QUERY_LENGTH = 100; // Same limit as in the app
const MAX_TIME = 5000; // In milliseconds
const TOOK_TOO_LONG = 50; // MongoDB's error code

const toWords = (query) => [
  ...new Set(query.normalize("NFC").split(/\s+/).filter(Boolean)),
];

// The app has a copy of this, to mark the words
// The same letter can be stored in several ways: é as one character, or as e with
// an accent after it. Some, such as the Hindi ड़, are always split by normalize().
const SPLIT_LETTERS = Array.from({ length: 0xffff }, (_, code) =>
  String.fromCharCode(code),
).filter(
  (letter) => /\p{L}/u.test(letter) && letter.normalize("NFC").length > 1,
);

const formsOf = (letter) => {
  const parts = letter.normalize("NFD");
  const forms = Array.from(
    { length: parts.length + 1 },
    (_, end) => parts.slice(0, end).normalize("NFC") + parts.slice(end),
  );
  for (const single of SPLIT_LETTERS) {
    const split = single.normalize("NFC");
    if (letter.includes(split)) forms.push(letter.replace(split, single));
  }
  return [...new Set(forms)];
};

// Matches the word in every such form. Nothing in it has a special meaning.
const toPattern = (word) =>
  word.replace(/\P{M}\p{M}*|\p{M}+/gu, (letter) => {
    const forms = formsOf(letter).map((form) =>
      form.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"),
    );
    return forms.length > 1 ? `(?:${forms.join("|")})` : forms[0];
  });

// Every word, in any order and also inside longer words
const containing = (field, words) => ({
  $and: words.map((word) => ({
    [field]: { $regex: toPattern(word), $options: "i" },
  })),
});

// The text of a message, or what is written below a photo
const matching = (words, contentField = "content") => [
  { type: "text", ...containing(contentField, words) },
  { type: "image", ...containing("attachment.caption", words) },
];

// Where the previous page ended: the time and id of its last message
const toPosition = ({ createdAt, _id }) => `${createdAt.getTime()}-${_id}`;
const fromPosition = (value) => {
  const [, time, id] =
    (typeof value === "string" && value.match(/^(\d{1,15})-([0-9a-f]{24})$/)) ||
    [];
  return id && { createdAt: new Date(Number(time)), _id: id };
};
const after = (position) =>
  position
    ? [
        {
          $or: [
            { createdAt: { $lt: position.createdAt } },
            { createdAt: position.createdAt, _id: { $lt: position._id } },
          ],
        },
      ]
    : [];

const newestFirst = (a, b) =>
  b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1);

const find = (Model, places, conditions) =>
  Model.find({ $or: places, $and: conditions, isDeleted: { $ne: true } })
    .sort({ createdAt: -1, _id: -1 })
    .limit(PAGE_SIZE + 1) // One more tells if there is another page
    .maxTimeMS(MAX_TIME);

// Between the user and one person, or everyone
const findInChats = (user, partnerId, words, position) =>
  find(
    Message,
    [
      {
        sender: user._id,
        ...(partnerId && { recipient: partnerId }),
        $or: matching(words),
      },
      {
        recipient: user._id,
        ...(partnerId && { sender: partnerId }),
        // They must not notice an edit that is hidden from them
        $or: [
          { contentForRecipient: null, $or: matching(words) },
          {
            contentForRecipient: { $type: "string" },
            $or: matching(words, "contentForRecipient"),
          },
        ],
      },
    ],
    [visibleTo(user._id), ...after(position)],
  )
    .populate("sender", "username avatar")
    .populate("recipient", "username avatar");

// In one group of the user, or all
const findInGroups = async (user, groupId, words, position) => {
  const groups = await Group.find({
    "members.user": user._id,
    ...(groupId && { _id: groupId }),
  });
  if (groups.length === 0) return [];
  return find(
    GroupMessage,
    groups.map((group) => ({
      group: group._id,
      ...visibleToMember(group.memberOf(user._id)),
    })),
    [{ $or: matching(words) }, ...after(position)],
  ).populate("sender", "username avatar");
};

const toResult = (message, userId) => {
  const isInGroup = message instanceof GroupMessage;
  const { sender, recipient, type } = message;
  const isOwn = sender.id === userId;
  const partner = isOwn ? recipient : sender;
  const content =
    (isInGroup || isOwn ? undefined : message.contentForRecipient) ??
    message.content;
  return {
    id: message.id,
    ...(isInGroup
      ? { groupId: message.group.toString() }
      : {
          partner: {
            id: partner.id,
            username: partner.username,
            avatar: partner.avatar,
          },
        }),
    senderId: sender.id,
    senderName: sender.username,
    type,
    text: type === "image" ? message.attachment.caption : content,
    timestamp: message.createdAt,
  };
};

// Messages of the user that contain all these words, newest first. Everywhere,
// or with `partnerId` or `groupId` in one chat. `next` of the answer, sent as
// `after`, returns the ones before them.
export const searchMessages = async (req, res) => {
  try {
    const { query, partnerId, groupId, after } = req.body ?? {};
    const words = typeof query === "string" ? toWords(query) : [];
    if (
      words.length === 0 ||
      query.length > MAX_QUERY_LENGTH ||
      query.includes("\0") // Not possible in a pattern
    ) {
      return res.status(400).json({ error: "Search for a few words" });
    }
    const position = fromPosition(after);
    if (
      [partnerId, groupId].some((id) => id !== undefined && !isValidId(id)) ||
      (after !== undefined && !position)
    ) {
      return res.status(400).json({ error: "Invalid search" });
    }

    const found = await Promise.all([
      groupId ? [] : findInChats(req.user, partnerId, words, position),
      partnerId ? [] : findInGroups(req.user, groupId, words, position),
    ]);
    const messages = found.flat().sort(newestFirst);
    const page = messages.slice(0, PAGE_SIZE);
    res.json({
      results: page
        // Someone may just have deleted their account
        .filter((m) => m.sender && (m.group || m.recipient))
        .map((message) => toResult(message, req.user.id)),
      next: messages.length > PAGE_SIZE ? toPosition(page.at(-1)) : null,
    });
  } catch (error) {
    if (error.code === TOOK_TOO_LONG) {
      return res
        .status(503)
        .json({ error: "This took too long. Try a longer word." });
    }
    // Not the whole error: it can contain the words
    console.error("Search messages error:", error.name, error.code);
    res.status(500).json({ error: "Please try again." });
  }
};
