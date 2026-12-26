import { useSyncExternalStore } from "react";

// Not in TypeScript's own types, as only Chrome, Edge and similar have it
interface InstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

// How this browser lets the user install the app. null if it is installed
// already or cannot be.
//
// button        we can open the browser's install window
// instructions  iPhone and iPad: only from the browser's own menu
export type InstallMethod = "button" | "instructions" | null;

const isInstalled =
  window.matchMedia("(display-mode: standalone)").matches ||
  ("standalone" in navigator && navigator.standalone === true);

// iPads present themselves as a Mac
const isApple =
  /iPhone|iPad/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

let promptEvent: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

const setPromptEvent = (event: InstallPromptEvent | null) => {
  promptEvent = event;
  listeners.forEach((listener) => listener());
};

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault(); // Our own button instead of the browser's banner
  setPromptEvent(event as InstallPromptEvent);
});
window.addEventListener("appinstalled", () => setPromptEvent(null));

const getMethod = (): InstallMethod => {
  if (isInstalled) return null;
  if (promptEvent) return "button";
  return isApple ? "instructions" : null;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useInstallMethod = () =>
  useSyncExternalStore(subscribe, getMethod);

export const install = async () => {
  const event = promptEvent;
  setPromptEvent(null); // Works once; the browser sends a new one if needed
  try {
    await event?.prompt();
  } catch (error) {
    console.error("Could not open the install window:", error);
  }
};
