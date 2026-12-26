import { Image as ImageIcon, Mic } from "lucide-react";
import type { Quote } from "@/lib/messages";
import { cn } from "@/lib/utils";

interface MessageQuoteProps {
  quote: Quote;
  title: React.ReactNode;
  isOnPrimary?: boolean; // Inside one of the user's own messages
  onClick?: () => void; // Goes to the message, if it is loaded
}

const MessageQuote = ({
  quote,
  title,
  isOnPrimary,
  onClick,
}: MessageQuoteProps) => {
  const Element = onClick ? "button" : "div";
  return (
    <Element
      {...(onClick && { type: "button", onClick })}
      className={cn(
        "block w-full min-w-0 rounded-lg border-l-4 px-2.5 py-1.5 text-left text-sm",
        isOnPrimary
          ? "border-primary-foreground/70 bg-primary-foreground/15"
          : "border-primary bg-muted",
        onClick &&
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current",
      )}
    >
      {quote.isDeleted ? (
        <span className="italic">Message not available</span>
      ) : (
        <>
          <span className="block truncate font-semibold">{title}</span>
          <span className="flex items-center gap-1">
            {quote.type === "image" && (
              <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            )}
            {quote.type === "voice" && (
              <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden />
            )}
            <span className="line-clamp-2 min-w-0 break-words">
              {quote.content}
            </span>
          </span>
        </>
      )}
    </Element>
  );
};

export default MessageQuote;
