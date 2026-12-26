// The number on the app's icon. Only some devices show it, and only once the
// app is installed. While the app is closed, public/sw.js updates it.
export const setUnreadBadge = async (count: number) => {
  if (!("setAppBadge" in navigator)) return;
  try {
    // 0 removes the number
    await navigator.setAppBadge(count);
  } catch {
    // Not installed, or not allowed
  }
};
