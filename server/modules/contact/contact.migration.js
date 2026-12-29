import Contact, { pairOf } from "./contact.model.js";
import Call from "../call/call.model.js";
import Message from "../chat/message.model.js";
import User from "../user/user.model.js";

const pairsIn = (Model, from, to, filter = {}) =>
  Model.aggregate([
    { $match: filter },
    { $group: { _id: { from: `$${from}`, to: `$${to}` } } },
  ]);

// People who wrote to or spoke with each other are contacts. That is not so yet
// for those who did before contact requests existed, or on a server of that
// version still running during an update. Safe to repeat, also after it was
// interrupted.
export const addExistingContacts = async () => {
  const [existing, ...found] = await Promise.all([
    Contact.distinct("pair"),
    pairsIn(Message, "sender", "recipient"),
    pairsIn(Call, "caller", "recipient", { answeredAt: { $type: "date" } }),
  ]);
  const known = new Set(existing);
  const pairs = found
    .flat()
    .map(({ _id: { from, to } }) => ({ from, to, pair: pairOf(from, to) }))
    // Without what people sent to themselves
    .filter(({ from, to, pair }) => !from.equals(to) && !known.has(pair));
  // Call history stays when an account is deleted
  const users = await User.find({
    _id: { $in: pairs.flatMap(({ from, to }) => [from, to]) },
  }).distinct("_id");
  const existingUsers = new Set(users.map(String));
  const missing = pairs.filter(
    ({ from, to }) =>
      existingUsers.has(String(from)) && existingUsers.has(String(to)),
  );
  if (missing.length === 0) return;
  await Contact.bulkWrite(
    missing.map(({ from, to, pair }) => ({
      updateOne: {
        filter: { pair },
        // Never changes what the two decided since, such as removing each other
        update: {
          $setOnInsert: {
            requester: from,
            recipient: to,
            status: "accepted",
            withdrawn: false,
          },
        },
        upsert: true,
      },
    })),
  );
  const count = new Set(missing.map(({ pair }) => pair)).size;
  console.log(`🤝 Contacts added for existing chats: ${count}`);
};
