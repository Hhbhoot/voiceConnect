import { z } from "zod";

// The server sends requests to this address, so only accept the push services
// of real browsers. Otherwise users could make it call any internal address.
const PUSH_SERVICES = [
  "fcm.googleapis.com", // Chrome, Edge on Android, Brave, Opera
  ".push.services.mozilla.com", // Firefox
  ".push.apple.com", // Safari
  ".notify.windows.com", // Edge on Windows
];

const isPushService = (value) => {
  const { protocol, hostname, port, username } = new URL(value);
  return (
    protocol === "https:" &&
    !port &&
    !username &&
    PUSH_SERVICES.some((service) =>
      service.startsWith(".")
        ? hostname.endsWith(service)
        : hostname === service,
    )
  );
};

const base64url = (maxLength) =>
  z
    .string()
    .max(maxLength)
    .regex(/^[A-Za-z0-9_-]+=*$/);

export const deviceIdSchema = z.string().regex(/^[0-9a-f]{32}$/);

export const subscribeSchema = z.object({
  deviceId: deviceIdSchema,
  subscription: z.object({
    endpoint: z
      .string()
      .max(2048)
      .refine((value) => URL.canParse(value) && isPushService(value), {
        message: "Unknown push service",
      }),
    keys: z.object({ p256dh: base64url(200), auth: base64url(100) }),
  }),
});
