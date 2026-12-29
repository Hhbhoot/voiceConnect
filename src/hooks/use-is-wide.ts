import { useSyncExternalStore } from "react";

// The same width as `lg:` in Tailwind
const query = window.matchMedia("(min-width: 1024px)");

const subscribe = (onChange: () => void) => {
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

// Is there room for a list and what is chosen in it, next to each other?
export const useIsWide = () =>
  useSyncExternalStore(subscribe, () => query.matches);
