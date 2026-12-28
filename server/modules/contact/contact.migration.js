import Contact, { pairOf } from "./contact.model.js";
import Call from "../call/call.model.js";
import Message from "../chat/message.model.js";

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
  const [accepted, ...found] = await Promise.all([
    Contact.distinct("pair", { status: "accepted" }),
    pairsIn(Message, "sender", "recipient"),
    pairsIn(Call, "caller", "recipient", { answeredAt: { $type: "date" } }),
  ]);
  const known = new Set(accepted);
  const missing = found
    .flat()
    .map(({ _id: { from, to } }) => ({ from, to, pair: pairOf(from, to) }))
    // Without what people sent to themselves
    .filter(({ from, to, pair }) => !from.equals(to) && !known.has(pair));
  if (missing.length === 0) return;
  await Contact.bulkWrite(
    missing.map(({ from, to, pair }) => ({
      updateOne: {
        filter: { pair },
        update: {
          $set: { status: "accepted", withdrawn: false },
          $setOnInsert: { requester: from, recipient: to },
        },
        upsert: true,
      },
    })),
  );
  const count = new Set(missing.map(({ pair }) => pair)).size;
  console.log(`🤝 Contacts added for existing chats: ${count}`);
};
