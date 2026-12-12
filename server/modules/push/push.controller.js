import { ZodError } from "zod";
import PushSubscription from "./push.model.js";
import { getVapidDetails } from "./push.service.js";
import { deviceIdSchema, subscribeSchema } from "./push.schema.js";

const MAX_DEVICES = 10;

const handleError = (res, error, message) => {
  if (error instanceof ZodError) {
    return res.status(400).json({ error: error.issues[0].message });
  }
  console.error(`${message}:`, error);
  res.status(500).json({ error: message });
};

// Key the browser needs to subscribe; null if push is not set up
export const getPublicKey = (req, res) => {
  res.json({ publicKey: getVapidDetails()?.publicKey ?? null });
};

export const subscribe = async (req, res) => {
  try {
    const { deviceId, subscription } = subscribeSchema.parse(req.body);
    const { endpoint, keys } = subscription;
    const user = req.user._id;

    // A shared browser keeps its endpoint: it now belongs to this user only
    await PushSubscription.findOneAndUpdate(
      { endpoint },
      { user, deviceId, keys },
      { upsert: true, runValidators: true },
    );
    // Drop this device's previous endpoint, and the oldest devices
    await PushSubscription.deleteMany({
      user,
      deviceId,
      endpoint: { $ne: endpoint },
    });
    const surplus = await PushSubscription.find({ user })
      .sort({ updatedAt: -1 })
      .skip(MAX_DEVICES)
      .select("_id");
    await PushSubscription.deleteMany({ _id: { $in: surplus } });

    res.status(201).json({ message: "Subscribed" });
  } catch (error) {
    handleError(res, error, "Failed to subscribe");
  }
};

export const unsubscribe = async (req, res) => {
  try {
    const deviceId = deviceIdSchema.parse(req.params.deviceId);
    await PushSubscription.deleteMany({ user: req.user._id, deviceId });
    res.json({ message: "Unsubscribed" });
  } catch (error) {
    handleError(res, error, "Failed to unsubscribe");
  }
};
