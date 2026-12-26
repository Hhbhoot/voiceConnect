import { Check, CheckCheck } from "lucide-react";
import type { MessageStatus } from "@/lib/messages";
import { cn } from "@/lib/utils";

const LABELS: Record<MessageStatus, string> = {
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
};

interface MessageTicksProps {
  status?: MessageStatus;
  className?: string;
}

// How far one of the user's own messages got
const MessageTicks = ({ status = "sent", className }: MessageTicksProps) => {
  const Icon = status === "sent" ? Check : CheckCheck;
  return (
    <span
      title={LABELS[status]}
      className={cn(
        "shrink-0",
        status === "read"
          ? "text-sky-600 dark:text-sky-400"
          : "text-muted-foreground/80",
        className,
      )}
    >
      <Icon
        className="h-4 w-4"
        strokeWidth={status === "read" ? 2.75 : 2}
        aria-hidden
      />
      <span className="sr-only">{LABELS[status]}</span>
    </span>
  );
};

export default MessageTicks;
