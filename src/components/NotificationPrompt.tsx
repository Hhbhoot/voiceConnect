import { useState } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
    <Card className="mb-6 border-0 shadow-lg bg-white/80 backdrop-blur-sm">
      <CardContent className="flex flex-col sm:flex-row sm:items-center gap-4 p-4">
        <Bell className="hidden sm:block w-5 h-5 text-indigo-600 shrink-0" />
        <div className="flex-1">
          <p className="font-medium text-gray-900">Don't miss a call</p>
          <p className="text-sm text-gray-500">
            Get notified about calls and messages when the app is closed.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={dismiss}>
            Not now
          </Button>
          <Button size="sm" onClick={turnOn}>
            Turn on
          </Button>
        </div>
      </CardContent>
    </Card>
  );
};

export default NotificationPrompt;
