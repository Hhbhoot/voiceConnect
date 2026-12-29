import { AlertCircle, Check, CheckCheck, Clock } from "lucide-react";
import type { Message } from "@/lib/messages";
import { cn } from "@/lib/utils";

const STATES = {
  sending: { label: "Waiting to be sent", icon: Clock, className: "p-px" },
  failed: {
    label: "Not sent",
    icon: AlertCircle,
    className: "text-destructive",
  },
  sent: { label: "Sent", icon: Check, className: "" },
  delivered: { label: "Delivered", icon: CheckCheck, className: "" },
  read: {
    label: "Read",
    icon: CheckCheck,
    className: "text-sky-700 dark:text-sky-300",
  },
};

// How far one of the user's own messages got
const MessageTicks = ({
  delivery,
  status = "sent",
  isOnPicture,
}: Pick<Message, "delivery" | "status"> & { isOnPicture?: boolean }) => {
  const state = delivery ?? status;
  const { label, icon: Icon, className } = STATES[state];
  return (
    <span
      title={label}
      className={cn(
        "shrink-0",
        className,
        isOnPicture && (state === "read" ? "text-sky-300" : "text-inherit"),
      )}
    >
      <Icon
        className="h-4 w-4"
        strokeWidth={state === "read" ? 2.75 : 2}
        aria-hidden
      />
      <span className="sr-only">{label}</span>
    </span>
  );
};

export default MessageTicks;
