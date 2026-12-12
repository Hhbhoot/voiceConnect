import { API_CONFIG } from "@/config/env";
import { createId } from "@/lib/utils";
import { authFetch, authService } from "./auth";

const DEVICE_KEY = "voiceconnect-device";

// Identifies this browser, so the server knows which devices show the app
export const getDeviceId = (): string => {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = createId();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
};

const isSupported = () =>
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

// True once the server sends notifications to this device. Pages in the
// background then leave them to the service worker.
let active = false;
export const isPushActive = () => active;

const toBytes = (base64url: string) => {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
};

const hasKey = (subscription: PushSubscription, key: Uint8Array) => {
  const current = subscription.options.applicationServerKey;
  return (
    !!current && new Uint8Array(current).every((byte, i) => byte === key[i])
  );
};

// Subscribes this device. Needs the notification permission; does nothing if
// the browser or the server does not support push. Safe to call repeatedly.
export const enablePush = async (): Promise<boolean> => {
  if (!isSupported() || Notification.permission !== "granted") return false;

  try {
    const response = await authFetch(`${API_CONFIG.BASE_URL}/push/key`);
    const { publicKey } = await response.json();
    if (!publicKey) return false;

    const key = toBytes(publicKey);
    const { pushManager } = await navigator.serviceWorker.ready;
    let subscription = await pushManager.getSubscription();
    if (subscription && !hasKey(subscription, key)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    });

    const saved = await authFetch(`${API_CONFIG.BASE_URL}/push/subscriptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: getDeviceId(), subscription }),
    });
    active = saved.ok;
  } catch (error) {
    console.error("Could not enable push notifications:", error);
    active = false;
  }
  return active;
};

// Stops notifications on this device, e.g. on logout so that the next person
// using this browser does not see them.
export const disablePush = async () => {
  active = false;
  const token = authService.getToken(); // Read now: logout removes it
  const forgetOnServer = token
    ? fetch(`${API_CONFIG.BASE_URL}/push/subscriptions/${getDeviceId()}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
        keepalive: true,
      })
    : Promise.resolve();

  const unsubscribe = async () => {
    if (!isSupported()) return;
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    await subscription?.unsubscribe();
  };

  const results = await Promise.allSettled([forgetOnServer, unsubscribe()]);
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Could not disable push notifications:", result.reason);
    }
  }
};
