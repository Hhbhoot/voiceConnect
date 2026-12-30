// Dates and times use the language of the user's browser

export const formatTime = (timestamp: string) =>
  new Date(timestamp).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });

// Seconds as 0:07, 12:30 or 1:02:30
export const formatDuration = (totalSeconds: number) => {
  const seconds = Math.max(0, Math.floor(totalSeconds) || 0);
  const pad = (value: number) => value.toString().padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}`
    : `${minutes}:${pad(seconds % 60)}`;
};

const daysAgo = (date: Date, now: Date) => {
  const startOf = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((startOf(now) - startOf(date)) / 86_400_000);
};

// "Today", "Yesterday", "Monday" or "12 Mar"
export const formatDay = (timestamp: string, now = new Date()) => {
  const date = new Date(timestamp);
  const days = daysAgo(date, now);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days > 1 && days < 7) {
    return date.toLocaleDateString(undefined, { weekday: "long" });
  }
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
};

// For lists: the time today, otherwise the day
export const formatShort = (timestamp: string, now = new Date()) =>
  daysAgo(new Date(timestamp), now) === 0
    ? formatTime(timestamp)
    : formatDay(timestamp, now);

// "Online" or "Last seen 14:05"
export const formatPresence = (user: {
  isOnline: boolean;
  lastSeen?: string;
}) =>
  user.isOnline
    ? "Online"
    : user.lastSeen
      ? `Last seen ${formatShort(user.lastSeen)}`
      : "Offline";

// "AK" for "Aisha Khan"
export const getInitials = (name: string) =>
  name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0].toUpperCase())
    .join("") || "?";

// "anna", "anna and bob", "anna, bob and carol"
export const joinNames = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
