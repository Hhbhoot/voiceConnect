import Group from "../group/group.model.js";
import { isValidId } from "../shared/validate.js";
import User from "../user/user.model.js";

const handle = (action, message) => async (req, res) => {
  try {
    await action(req, res);
  } catch (error) {
    console.error(`${message}:`, error);
    res.status(500).json({ error: message });
  }
};

// Ids of the people and groups the signed-in user muted
export const getMuted = handle(async (req, res) => {
  res.json(await User.mutedBy(req.user._id));
}, "Failed to fetch muted chats");

const save = async (req, res, change) => {
  await User.updateOne({ _id: req.user._id }, change, { timestamps: false });
  // Only to the user's own tabs and devices. Nobody else is told.
  req.app.get("io").to(req.user.id).emit("mutes-changed");
  res.json({ ok: true });
};

const getId = (req, res) => {
  const id = req.params.chatId.toLowerCase();
  if (isValidId(id)) return id;
  res.status(400).json({ error: "Invalid id" });
  return null;
};

export const mute = handle(async (req, res) => {
  const id = getId(req, res);
  if (!id) return;
  const exists =
    id !== req.user.id &&
    ((await Group.findFor(req.user._id, id)) ||
      (await User.exists({ _id: id })));
  if (!exists) {
    return res.status(404).json({ error: "This chat no longer exists" });
  }
  await save(req, res, { $addToSet: { muted: id } });
}, "This chat could not be muted");

export const unmute = handle(async (req, res) => {
  const id = getId(req, res);
  if (id) await save(req, res, { $pull: { muted: id } });
}, "This chat could not be unmuted");
