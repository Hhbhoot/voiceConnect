import { cn } from "@/lib/utils";

interface MessageReactionsProps {
  own?: string | null;
  theirs?: string | null;
  partnerName: string;
  disabled: boolean;
  onReact: (emoji: string | null) => void;
}

// Below a message. Pressing one adds the same reaction or takes it back.
const MessageReactions = ({
  own,
  theirs,
  partnerName,
  disabled,
  onReact,
}: MessageReactionsProps) => {
  const emojis = [...new Set([theirs, own])].filter((e): e is string => !!e);
  if (emojis.length === 0) return null;

  return (
    <div className="relative z-10 -mt-1.5 flex gap-1 px-2">
      {emojis.map((emoji) => {
        const isOwn = emoji === own;
        const isBoth = isOwn && emoji === theirs;
        const names = isBoth
          ? `${partnerName} and you`
          : isOwn
            ? "you"
            : partnerName;
        return (
          <button
            key={emoji}
            type="button"
            aria-pressed={isOwn}
            aria-label={`${emoji} from ${names}`}
            title={`${emoji} from ${names}`}
            disabled={disabled}
            onClick={() => onReact(isOwn ? null : emoji)}
            className={cn(
              "flex h-7 min-w-9 items-center justify-center gap-1 rounded-full border bg-card px-2 text-sm text-card-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isOwn && "border-primary",
              !disabled && "hover:bg-accent",
            )}
          >
            {emoji}
            {isBoth && <span className="text-xs font-medium">2</span>}
          </button>
        );
      })}
    </div>
  );
};

export default MessageReactions;
