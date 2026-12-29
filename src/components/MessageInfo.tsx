import MessageTicks from "@/components/MessageTicks";
import { formatTime } from "@/lib/format";
import type { Message } from "@/lib/messages";
import { cn } from "@/lib/utils";

interface MessageInfoProps {
  message: Message;
  isOwn: boolean;
  isOnPicture?: boolean;
  className?: string;
}

// In the corner of a message: when it was sent, and how far it got
const MessageInfo = ({
  message,
  isOwn,
  isOnPicture,
  className,
}: MessageInfoProps) => (
  <span
    className={cn(
      "flex select-none items-center gap-1 whitespace-nowrap text-[0.6875rem] leading-4",
      isOnPicture && "rounded-full bg-black/60 px-2 py-0.5 text-white",
      className,
    )}
  >
    <span
      className={cn(
        "flex gap-1",
        // Not on text that is pale already
        !isOnPicture && !message.isDeleted && !message.delivery && "opacity-75",
      )}
    >
      {message.isEdited && !message.isDeleted && <span>Edited</span>}
      <time dateTime={message.timestamp}>{formatTime(message.timestamp)}</time>
    </span>
    {isOwn && !message.isDeleted && (
      <MessageTicks
        delivery={message.delivery}
        status={message.status}
        isOnPicture={isOnPicture}
      />
    )}
  </span>
);

export default MessageInfo;
