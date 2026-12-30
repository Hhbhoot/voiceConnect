import { sendNotification } from "web-push";
import User from "../user/user.model.js";
import PushSubscription from "./push.model.js";

const SEND_TIMEOUT = 10000;

// null when push notifications are not set up on this server
export const getVapidDetails = () => {
  const { VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;
  if (!VAPID_SUBJECT || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return null;
  return {
    subject: VAPID_SUBJECT,
    publicKey: VAPID_PUBLIC_KEY,
    privateKey: VAPID_PRIVATE_KEY,
  };
};

const send = async (subscription, payload, options) => {
  try {
    await sendNotification(
      { endpoint: subscription.endpoint, keys: subscription.keys },
      payload,
      options,
    );
    return true;
  } catch (error) {
    // The browser was uninstalled, or the permission was taken back
    if (error.statusCode === 404 || error.statusCode === 410) {
      await PushSubscription.deleteOne({ _id: subscription._id });
    } else {
      console.error(
        "Push notification error:",
        error.statusCode ?? error.message,
      );
    }
    return false;
  }
};

// Notifies the user's devices, except those showing the app right now (the app
// itself informs them). Resolves to the number of devices reached.
//
// notification  { title, body, tag, url, ... } as used in public/sw.js, or a
//               function that loads it, only called if a device needs it
// ttl           seconds to keep trying while a device is off
// topic         replaces an earlier undelivered notification with this topic
// exceptDevice  device that caused the notification
// chatId        person or group it is about: nothing is sent if the user muted it
export const notifyDevices = async (
  io,
  userId,
  notification,
  { ttl, topic, exceptDevice, chatId },
) => {
  try {
    const vapidDetails = getVapidDetails();
    if (!vapidDetails) return 0;

    const [subscriptions, sockets] = await Promise.all([
      PushSubscription.find({ user: userId }),
      io.in(userId).fetchSockets(),
    ]);
    const skipped = new Set(
      sockets.filter((s) => s.data.visible).map((s) => s.data.deviceId),
    );
    if (exceptDevice) skipped.add(exceptDevice);

    const targets = subscriptions.filter(
      ({ deviceId }) => !skipped.has(deviceId),
    );
    if (targets.length === 0) return 0;
    if (chatId && (await User.exists({ _id: userId, muted: chatId }))) return 0;

    const payload = JSON.stringify(
      typeof notification === "function" ? await notification() : notification,
    );
    const results = await Promise.all(
      targets.map((subscription) =>
        send(subscription, payload, {
          vapidDetails,
          TTL: ttl,
          topic,
          urgency: "high",
          timeout: SEND_TIMEOUT,
        }),
      ),
    );
    return results.filter(Boolean).length;
  } catch (error) {
    console.error("Push notification error:", error);
    return 0;
  }
};
