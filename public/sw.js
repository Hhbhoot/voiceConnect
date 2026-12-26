/// <reference lib="webworker" />

// Opens the app without internet, and shows notifications while it is closed or
// in the background.

// Holds the files of the app itself, nothing personal: requests to the server
// are never stored
const CACHE = "app-v1";
const PAGE = "/index.html"; // Every address of the app shows this page
const PAGE_TIMEOUT = 3000;
const FILE_TIMEOUT = 60000;

const isHtml = (response) =>
  (response.headers.get("content-type") || "").includes("text/html");

const toResponse = (body, type) =>
  new Response(body, { headers: { "Content-Type": type } });

const failAfter = (ms) =>
  new Promise((_, reject) =>
    setTimeout(() => reject(new Error("Took too long")), ms),
  );

// Files whose name changes with their content, so a stored one is never old
const findAssets = (html) =>
  [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(
    ([, path]) => path,
  );

const download = async (path) => {
  const response = await fetch(path);
  // A file that is gone is answered with the page
  if (!response.ok || isHtml(response)) throw new Error(`No file ${path}`);
  const type = response.headers.get("content-type") || "";
  return { path, file: toResponse(await response.blob(), type) };
};

// Stores the page and its files for opening without internet. Fails if a file
// cannot be downloaded: this version would not work yet. Having no space to
// store it is no failure.
const savePage = async (response) => {
  if (!response.ok || !isHtml(response)) return;
  const html = await response.text();
  const assets = findAssets(html);
  if (assets.length === 0) return; // Not the app, e.g. a page of the host

  const cache = await caches.open(CACHE);
  const stored = (await cache.keys()).map(({ url }) => new URL(url).pathname);
  const files = await Promise.race([
    Promise.all(assets.filter((path) => !stored.includes(path)).map(download)),
    failAfter(FILE_TIMEOUT),
  ]);

  try {
    await Promise.all(files.map(({ path, file }) => cache.put(path, file)));
    const previous = await cache.match(PAGE);
    // Not the response itself, as that contains the address that was opened
    await cache.put(PAGE, toResponse(html, "text/html; charset=utf-8"));

    // The previous version may still be loading its files
    const used = previous ? findAssets(await previous.text()) : [];
    used.push(...assets);
    await Promise.all(
      stored
        .filter((path) => /\.(js|css)$/.test(path) && !used.includes(path))
        .map((path) => cache.delete(path)),
    );
  } catch (error) {
    console.error("App not stored for offline use:", error);
  }
};

// One at a time, as they store and remove the same files
let saving = Promise.resolve();
const queueSave = (response) => {
  const result = saving.then(() => savePage(response));
  saving = result.catch(() => {});
  return result;
};

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    fetch("/", { cache: "no-store" })
      .then(queueSave)
      .catch(() => {
        // Stored the next time a page is opened
      }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// undefined if there is none, or if the browser's storage is broken
const findStored = async (request) => {
  try {
    const cache = await caches.open(CACHE);
    return await cache.match(request, { ignoreVary: true });
  } catch (error) {
    console.error("Could not read the stored app:", error);
  }
};

// The newest version if it arrives in time with all its files, otherwise the
// stored one
const openPage = async (network, saved) => {
  const stored = await findStored(PAGE);
  if (!stored) return network;
  try {
    await Promise.race([saved, failAfter(PAGE_TIMEOUT)]);
    const response = await network;
    return response.status < 500 ? response : stored;
  } catch {
    return stored;
  }
};

const openAsset = async (event) => {
  const stored = await findStored(event.request);
  if (stored) return stored;

  const response = await fetch(event.request);
  if (response.status === 200 && !isHtml(response)) {
    const copy = response.clone();
    event.waitUntil(
      caches
        .open(CACHE)
        .then((cache) => cache.put(event.request, copy))
        .catch(() => {
          // Not stored: the app works without
        }),
    );
  }
  return response;
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    const network = fetch(request);
    const saved = network.then((response) => queueSave(response.clone()));
    event.waitUntil(saved.catch(() => {}));
    event.respondWith(openPage(network, saved));
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(openAsset(event));
  }
});

// The number on the app's icon, where the device supports it
const showUnread = async (count) => {
  if (!Number.isInteger(count) || !("setAppBadge" in navigator)) return;
  try {
    await navigator.setAppBadge(count);
  } catch {
    // Not installed, or not allowed
  }
};

// Sent by the server, see server/modules/push/push.service.js
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // Browsers require a notification for every push, even an unreadable one
  }

  const isCall = message.type === "call";
  event.waitUntil(showUnread(message.unreadCount));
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
