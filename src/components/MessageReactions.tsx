import { joinNames } from "@/lib/format";
import type { ReactionSum } from "@/lib/messages";
import { cn } from "@/lib/utils";

interface MessageReactionsProps {
  reactions: ReactionSum[];
  nameOf: (userId: string) => string; // Not for the user
  disabled?: boolean;
  isOnRight?: boolean; // Below one of the user's own messages
  onReact: (emoji: string | null) => void;
}

// Below a message. Pressing one adds the same reaction or takes it back.
const MessageReactions = ({
  reactions,
  nameOf,
  disabled = false,
  isOnRight = false,
  onReact,
}: MessageReactionsProps) => {
  if (reactions.length === 0) return null;

  return (
    <div
      className={cn(
        "relative z-10 -mt-1.5 flex flex-wrap gap-1 px-2",
        isOnRight && "justify-end",
      )}
    >
      {reactions.map(({ emoji, others, isOwn }) => {
        const names = [...others.map(nameOf), ...(isOwn ? ["you"] : [])];
        const label = `${emoji} from ${joinNames(names)}`;
        return (
          <button
            key={emoji}
            type="button"
            aria-pressed={isOwn}
            aria-label={label}
            title={label}
            disabled={disabled}
            onClick={(event) => {
              // This button disappears: the message gets the focus instead
              if (isOwn && others.length === 0) {
                event.currentTarget
                  .closest("li")
                  ?.focus({ preventScroll: true });
              }
              onReact(isOwn ? null : emoji);
            }}
            className={cn(
              "flex h-7 min-w-9 items-center justify-center gap-1 rounded-full border bg-card px-2 text-sm text-card-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isOwn && "border-primary",
              !disabled && "hover:bg-accent",
            )}
          >
            {emoji}
            {names.length > 1 && (
              <span className="text-xs font-medium">{names.length}</span>
            )}
          </button>
        );
      })}
    </div>
  );
};

export default MessageReactions;
