import mongoose from "mongoose";

const user = { type: mongoose.Schema.Types.ObjectId, ref: "User" };

export const pairOf = (userId, partnerId) =>
  [userId, partnerId]
    .map((id) => String(id).toLowerCase())
    .sort()
    .join("-");

// Two people of whom one asked to be a contact of the other. They can only
// write to and call each other once the other person accepted.
//
// The requester is never told that they were declined, and asking again after
// taking a request back does not undo it.
//
// "removed" (always withdrawn too): they were contacts until one of the two
// removed the other. Either can ask again.
const contactSchema = new mongoose.Schema(
  {
    pair: { type: String, required: true, unique: true }, // See pairOf
    requester: { ...user, required: true, index: true },
    recipient: { ...user, required: true, index: true },
    status: {
      type: String,
      enum: ["pending", "accepted", "declined", "removed"],
      default: "pending",
    },
    // The requester took the request back
    withdrawn: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// What the other person is to this user: "contact", "outgoing" (asked by this
// user), "incoming" or "none"
contactSchema.methods.relationFor = function (userId) {
  if (this.status === "accepted") return "contact";
  if (this.withdrawn) return "none";
  if (this.requester.equals(userId)) return "outgoing";
  return this.status === "pending" ? "incoming" : "none";
};

contactSchema.statics.areContacts = async function (userId, partnerId) {
  return Boolean(
    await this.exists({ pair: pairOf(userId, partnerId), status: "accepted" }),
  );
};

const findPartners = async (Contact, userId, filter) => {
  const contacts = await Contact.find({
    ...filter,
    $or: [{ requester: userId }, { recipient: userId }],
  });
  return contacts.map((contact) => {
    const { requester, recipient } = contact;
    const id = requester.equals(userId) ? recipient : requester;
    return { id: id.toString(), relation: contact.relationFor(id) };
  });
};

// Ids of the contacts of this user
contactSchema.statics.partnersOf = async function (userId) {
  const partners = await findPartners(this, userId, { status: "accepted" });
  return partners.map(({ id }) => id);
};

// Ids of the people who see this user as a contact or in a request, except
// people who only have a request of theirs and blocked them
contactSchema.statics.viewersOf = async function (userId, blockers) {
  const partners = await findPartners(this, userId, { withdrawn: false });
  return partners
    .filter(
      ({ id, relation }) =>
        relation === "contact" ||
        relation === "outgoing" ||
        (relation === "incoming" && !blockers.includes(id)),
    )
    .map(({ id }) => id);
};

export default mongoose.model("Contact", contactSchema);
