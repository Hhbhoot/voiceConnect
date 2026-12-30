import { useRef, useState } from "react";
import {
  Info,
  MoreHorizontal,
  Pencil,
  Plus,
  Reply,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { canEdit, type Message } from "@/lib/messages";
import { cn } from "@/lib/utils";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

interface MessageMenuProps {
  message: Message;
  isOwn: boolean;
  canWrite: boolean; // Not while the other person is blocked
  ownReaction?: string | null;
  onReact: (emoji: string | null) => void;
  onMoreReactions: () => void;
  onReply: () => void;
  onInfo?: () => void; // Only in groups
  onEdit: () => void;
  onDelete: () => void;
}

const MessageMenu = ({
  message,
  isOwn,
  canWrite,
  ownReaction,
  onReact,
  onMoreReactions,
  onReply,
  onInfo,
  onEdit,
  onDelete,
}: MessageMenuProps) => {
  // Controlled, so that the time limit for editing is checked on opening
  const [isOpen, setIsOpen] = useState(false);
  // Runs once the menu is closed, as it moves the focus somewhere else
  const chosenRef = useRef<() => void>();
  const choose = (action: () => void) => () => (chosenRef.current = action);
  const canChange = canWrite && !message.isDeleted;

  return (
    <DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Options for ${message.isDeleted ? "deleted message" : message.content.slice(0, 60)}`}
          className="h-8 w-8 shrink-0 self-center text-muted-foreground focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:hover)]:[&:not(:focus-visible,[data-state=open])]:opacity-0 [@media(hover:hover)]:group-hover:!opacity-100"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={isOwn ? "end" : "start"}
        onCloseAutoFocus={(event) => {
          const action = chosenRef.current;
          if (!action) return;
          chosenRef.current = undefined;
          event.preventDefault();
          action();
        }}
      >
        {canChange && (
          <>
            <div role="group" aria-label="React" className="flex flex-wrap">
              {QUICK_REACTIONS.map((emoji) => {
                const isChosen = emoji === ownReaction;
                return (
                  <DropdownMenuItem
                    key={emoji}
                    onSelect={() => onReact(isChosen ? null : emoji)}
                    aria-label={
                      isChosen ? `Remove ${emoji}` : `React with ${emoji}`
                    }
                    className={cn(
                      "h-10 w-10 justify-center p-0 text-xl",
                      isChosen && "bg-primary/15",
                    )}
                  >
                    {emoji}
                  </DropdownMenuItem>
                );
              })}
              <DropdownMenuItem
                onSelect={choose(onMoreReactions)}
                aria-label="More reactions"
                className="h-10 w-10 justify-center p-0 text-muted-foreground"
              >
                <Plus className="h-5 w-5" />
              </DropdownMenuItem>
            </div>
            <DropdownMenuSeparator />
          </>
        )}
        {canChange && (
          <DropdownMenuItem onSelect={choose(onReply)}>
            <Reply className="mr-2 h-4 w-4" />
            Reply
          </DropdownMenuItem>
        )}
        {canChange && isOwn && canEdit(message) && (
          <DropdownMenuItem onSelect={choose(onEdit)}>
            <Pencil className="mr-2 h-4 w-4" />
            Edit
          </DropdownMenuItem>
        )}
        {onInfo && !message.isDeleted && (
          <DropdownMenuItem onSelect={choose(onInfo)}>
            <Info className="mr-2 h-4 w-4" />
            Info
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={choose(onDelete)}>
          <Trash2 className="mr-2 h-4 w-4" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default MessageMenu;
