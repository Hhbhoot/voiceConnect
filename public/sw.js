/// <reference lib="webworker" />

// Shows notifications while the app is closed or in the background.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  // Earlier versions stored files here that were never used
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

// Sent by the server, see server/modules/push/push.service.js
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // Browsers require a notification for every push, even an unreadable one
  }

  const isCall = message.type === "call";
  event.waitUntil(
    self.registration.showNotification(message.title || "VoiceConnect", {
      body: message.body || "You have a new notification",
      icon: "/app-icon-192.png",
      badge: "/notification-badge.png",
      tag: message.tag,
      renotify: Boolean(message.tag) && !message.silent,
      silent: Boolean(message.silent),
      requireInteraction: isCall,
      vibrate: isCall ? [500, 250, 500, 250, 500, 250, 500] : undefined,
      data: { type: message.type, url: message.url },
    }),
  );
});

// Opens a page of the app, in a tab that is already open if possible
const openApp = async (url) => {
  // Only pages of this app
  const target = new URL(url || "/dashboard", self.location.origin);
  if (target.origin !== self.location.origin) return;

  const tabs = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const tab = tabs.find((t) => t.visibilityState === "visible") || tabs[0];
  if (tab) {
    tab.postMessage({ type: "open", url: target.pathname + target.search });
    await tab.focus();
  } else {
    await self.clients.openWindow(target.href);
  }
};

const markAsRead = async ({ apiUrl, userId, senderId, token }) => {
  if (!apiUrl || !userId || !senderId || !token) return;
  try {
    const response = await fetch(`${apiUrl}/chat/${userId}/${senderId}/read`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Status ${response.status}`);
  } catch (error) {
    console.error("Error marking messages as read:", error);
  }
};

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};

  event.waitUntil(
    event.action === "mark_read" ? markAsRead(data) : openApp(data.url),
  );
});
