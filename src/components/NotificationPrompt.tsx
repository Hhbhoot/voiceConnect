import { useState } from "react";
import { Bell } from "lucide-react";
import PromptCard from "@/components/PromptCard";
import { Button } from "@/components/ui/button";
import { notificationService } from "@/services/notifications";
import { enablePush } from "@/services/push";
import { getSettings } from "@/services/settings";

const DISMISSED_KEY = "voiceconnect-notification-prompt-dismissed";

// Browsers only show their permission question after a click, so ask here first
const NotificationPrompt = ({
  fallback,
}: {
  fallback: React.ReactNode; // Shown when there is nothing to ask
}) => {
  const [isVisible, setIsVisible] = useState(
    () =>
      "Notification" in window &&
      Notification.permission === "default" &&
      getSettings().notifications &&
      !localStorage.getItem(DISMISSED_KEY),
  );

  if (!isVisible) return fallback;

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
    <PromptCard
      icon={Bell}
      title="Don't miss a call"
      description="Get notified about calls and messages when the app is closed."
    >
      <Button size="sm" onClick={turnOn}>
        Turn on
      </Button>
      <Button variant="ghost" size="sm" onClick={dismiss}>
        Not now
      </Button>
    </PromptCard>
  );
};

export default NotificationPrompt;
