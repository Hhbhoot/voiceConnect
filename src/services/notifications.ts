import { API_CONFIG } from "@/config/env";
import { isPushActive } from "./push";
import { getSettings } from "./settings";

// Enhanced notification service for VoiceConnect with chat notifications

export class NotificationService {
  private static instance: NotificationService;
  private permission: NotificationPermission = "default";
  private activeNotifications: Map<string, Notification> = new Map();

  private constructor() {
    this.checkPermission();
    this.setupVisibilityListener();
  }

  static getInstance(): NotificationService {
    if (!NotificationService.instance) {
      NotificationService.instance = new NotificationService();
    }
    return NotificationService.instance;
  }

  private checkPermission() {
    if ("Notification" in window) {
      this.permission = Notification.permission;
    }
  }

  // Allowed by the browser and switched on in Settings. In the background, the
  // server's push notifications take over if this device receives them.
  private canNotify(): boolean {
    const handledByPush =
      document.visibilityState === "hidden" && isPushActive();
    return (
      this.permission === "granted" &&
      getSettings().notifications &&
      !handledByPush
    );
  }

  private setupVisibilityListener() {
    // Listen for page visibility changes
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        // Clear chat notifications when user returns to the app
        this.clearChatNotifications();
      }
    });
  }

  async requestPermission(): Promise<boolean> {
    if (!("Notification" in window)) {
      return false;
    }

    if (this.permission === "granted") {
      return true;
    }

    if (this.permission === "default") {
      const permission = await Notification.requestPermission();
      this.permission = permission;
      return permission === "granted";
    }

    return false;
  }

  // Chat message notifications
  async showChatMessageNotification(
    senderName: string,
    message: string,
    senderAvatar?: string,
    chatId?: string,
    currentUserId?: string,
  ) {
    // Only show notification if page is not visible or user is not in the specific chat
    if (
      this.canNotify() &&
      (document.visibilityState === "hidden" ||
        this.shouldShowChatNotification(chatId))
    ) {
      const title = senderName;
      const options = {
        body: this.truncateMessage(message),
        icon: senderAvatar || "/app-icon-192.png",
        tag: `chat-${chatId}`, // One per sender; the server uses the same tag
        requireInteraction: false,
        badge: "/notification-badge.png",
        data: {
          type: "chat",
          url: `/chat?user=${chatId}`,
          senderId: chatId,
          senderName,
          timestamp: Date.now(),
          token: localStorage.getItem("token"),
          userId: currentUserId, // We need to add this argument to the function
          apiUrl: API_CONFIG.BASE_URL,
        },
        actions: [
          { action: "reply", title: "Reply" },
          { action: "mark_read", title: "Mark as Read" },
        ],
      } as any;

      if ("serviceWorker" in navigator) {
        try {
          const registration = await navigator.serviceWorker.ready;
          await registration.showNotification(title, options);
          return null; // showNotification returns void promise
        } catch (error) {
          console.error("Error showing SW notification:", error);
          // Fallback to standard notification without actions
          const { actions, ...fallbackOptions } = options;
          return new Notification(title, fallbackOptions);
        }
      } else {
        // Fallback for browsers without SW support
        const { actions, ...fallbackOptions } = options;
        return new Notification(title, fallbackOptions);
      }
    }
    return null;
  }

  // While the app is in the background, for a device without push notifications
  async showGroupNotification(groupId: string, name: string, text: string) {
    if (!this.canNotify()) return;
    const options = {
      body: this.truncateMessage(text, 80),
      icon: "/app-icon-192.png",
      badge: "/notification-badge.png",
      tag: `group-${groupId}`, // The server uses the same tag
      data: { type: "group", url: `/group?id=${groupId}` },
    };
    try {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(name, options);
    } catch (error) {
      console.error("Error showing group notification:", error);
    }
  }

  // Check if we should show chat notification based on current route
  private shouldShowChatNotification(chatId?: string): boolean {
    const currentPath = window.location.pathname;

    // Don't show notification if user is already in chat with the sender
    if (currentPath === "/chat" && chatId) {
      // Check if currently chatting with the sender (this would need to be passed from chat component)
      const urlParams = new URLSearchParams(window.location.search);
      const currentChatUser = urlParams.get("user");
      return currentChatUser !== chatId;
    }

    // Show notification if user is not on chat page
    return currentPath !== "/chat";
  }

  private navigateToChat(userId: string, userName: string) {
    // This would need to be implemented based on your routing logic
    // For now, we'll dispatch a custom event that components can listen to
    window.dispatchEvent(
      new CustomEvent("navigateToChat", {
        detail: { userId, userName },
      }),
    );
  }

  private truncateMessage(message: string, maxLength: number = 50): string {
    if (message.length <= maxLength) return message;
    return message.substring(0, maxLength) + "...";
  }

  // Incoming call notifications (existing)
  async showIncomingCallNotification(
    callerName: string,
    callerAvatar?: string,
  ) {
    if (this.canNotify()) {
      const title = `${callerName} is calling`;
      const options = {
        body: "Click to answer the call",
        icon: callerAvatar || "/app-icon-192.png",
        tag: "voiceconnect-incoming-call",
        requireInteraction: true,
        data: {
          type: "call",
          url: "/dashboard",
          callerName,
          timestamp: Date.now(),
        },
        actions: [
          { action: "answer", title: "Answer" },
          { action: "decline", title: "Decline" },
        ],
      } as any;

      if ("serviceWorker" in navigator) {
        try {
          const registration = await navigator.serviceWorker.ready;
          await registration.showNotification(title, options);
          return null;
        } catch (error) {
          console.error("Error showing SW call notification:", error);
          const { actions, ...fallbackOptions } = options;
          const notification = new Notification(title, fallbackOptions);
          // Auto-close after 30 seconds
          setTimeout(() => {
            notification.close();
          }, 30000);
          return notification;
        }
      } else {
        const { actions, ...fallbackOptions } = options;
        const notification = new Notification(title, fallbackOptions);
        setTimeout(() => {
          notification.close();
        }, 30000);
        return notification;
      }
    }
    return null;
  }

  // Missed message summary (when user has been away)
  showMissedMessagesNotification(count: number, senders: string[]) {
    if (this.canNotify() && count > 0) {
      const senderText =
        senders.length === 1
          ? senders[0]
          : senders.length === 2
            ? `${senders[0]} and ${senders[1]}`
            : `${senders[0]} and ${senders.length - 1} others`;

      new Notification(`💬 ${count} new message${count > 1 ? "s" : ""}`, {
        body: `From ${senderText}`,
        icon: "/app-icon-192.png",
        tag: "voiceconnect-missed-messages",
        requireInteraction: false,
        data: {
          type: "missed_messages",
          count,
          senders,
          timestamp: Date.now(),
        },
      });
    }
  }

  // Call notifications (existing)
  showCallEndedNotification(callerName: string, duration: number) {
    if (this.canNotify()) {
      const minutes = Math.floor(duration / 60);
      const seconds = duration % 60;
      const durationText =
        minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;

      new Notification(`📞 Call ended`, {
        body: `Call with ${callerName} lasted ${durationText}`,
        icon: "/app-icon-192.png",
        tag: "voiceconnect-call-ended",
        data: {
          type: "call_ended",
          callerName,
          duration,
          timestamp: Date.now(),
        },
      });
    }
  }

  showMissedCallNotification(callerName: string) {
    if (this.canNotify()) {
      new Notification(`📞 Missed call from ${callerName}`, {
        body: "You missed a call",
        icon: "/app-icon-192.png",
        tag: "voiceconnect-missed-call",
        requireInteraction: true,
        data: {
          type: "missed_call",
          callerName,
          timestamp: Date.now(),
        },
      });
    }
  }

  // Clear specific notification types
  clearCallNotifications() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready.then((registration) => {
        registration
          .getNotifications({ tag: "voiceconnect-incoming-call" })
          .then((notifications) => {
            notifications
              // Keep "missed call", which uses the same tag
              .filter((notification) => notification.data?.type === "call")
              .forEach((notification) => notification.close());
          });
      });
    }
  }

  clearChatNotifications() {
    // Clear all active chat notifications
    this.activeNotifications.forEach((notification, id) => {
      if (id.startsWith("chat-")) {
        notification.close();
        this.activeNotifications.delete(id);
      }
    });

    // Clear service worker notifications for chat
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready.then((registration) => {
        registration.getNotifications().then((notifications) => {
          notifications.forEach((notification) => {
            if (["chat", "group"].includes(notification.data?.type)) {
              notification.close();
            }
          });
        });
      });
    }
  }

  clearAllNotifications() {
    // Clear all active notifications
    this.activeNotifications.forEach((notification) => {
      notification.close();
    });
    this.activeNotifications.clear();

    // Clear service worker notifications
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready.then((registration) => {
        registration.getNotifications().then((notifications) => {
          notifications.forEach((notification) => notification.close());
        });
      });
    }
  }

  // Get notification history/stats
  getNotificationStats() {
    return {
      permission: this.permission,
      activeCount: this.activeNotifications.size,
      isSupported: "Notification" in window,
    };
  }
}

export const notificationService = NotificationService.getInstance();
