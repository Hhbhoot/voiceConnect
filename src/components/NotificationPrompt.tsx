import { useState } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { notificationService } from "@/services/notifications";
import { enablePush } from "@/services/push";
import { getSettings } from "@/services/settings";

const DISMISSED_KEY = "voiceconnect-notification-prompt-dismissed";

// Browsers only show their permission question after a click, so ask here first
const NotificationPrompt = () => {
  const [isVisible, setIsVisible] = useState(
    () =>
      "Notification" in window &&
      Notification.permission === "default" &&
      getSettings().notifications &&
      !localStorage.getItem(DISMISSED_KEY),
  );

  if (!isVisible) return null;

  const turnOn = async () => {
    const granted = await notificationService.requestPermission();
    setIsVisible(false);
    if (granted) await enablePush();
  };

  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, "true");
    setIsVisible(false);
  };

  return (
    <section className="mb-6 flex flex-col gap-4 rounded-lg border bg-card p-4 sm:flex-row sm:items-center">
      <Bell
        className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block"
        aria-hidden
      />
      <div className="flex-1">
        <h2 className="text-sm font-medium">Don't miss a call</h2>
        <p className="text-sm text-muted-foreground">
          Get notified about calls and messages when the app is closed.
        </p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={turnOn}>
          Turn on
        </Button>
        <Button variant="ghost" size="sm" onClick={dismiss}>
          Not now
        </Button>
      </div>
    </section>
  );
};

export default NotificationPrompt;
