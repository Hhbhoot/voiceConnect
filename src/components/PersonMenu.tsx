import { useRef, useState } from "react";
import {
  Ban,
  Bell,
  BellOff,
  Flag,
  MoreVertical,
  Search,
  UserMinus,
} from "lucide-react";
import ReportDialog from "@/components/ReportDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBlocks } from "@/contexts/BlockContext";
import { useContacts } from "@/contexts/ContactContext";
import { useMutes } from "@/contexts/MuteContext";
import type { Person } from "@/services/contacts";

export type PersonAction = "remove" | "block" | "report";

interface PersonMenuProps {
  person: Person;
  isContact?: boolean;
  canMute?: boolean; // Their messages
  onSearch?: (button: HTMLElement) => void; // The messages of their chat
  onChoose: (action: PersonAction, person: Person, button: HTMLElement) => void;
}

// Remove, block or report someone, see usePersonDialogs
export const PersonMenu = ({
  person,
  isContact = false,
  canMute = false,
  onSearch,
  onChoose,
}: PersonMenuProps) => {
  const { isBlocked, isSaving } = useBlocks();
  const { isSaving: isSavingContact } = useContacts();
  const { isMuted, setMuted } = useMutes();
  const muted = isMuted(person.id);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Passed on once the menu is closed, as it moves the focus back
  const chosenRef = useRef<PersonAction | "search" | null>(null);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={buttonRef}
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground"
          aria-label={`More options for ${person.username}`}
        >
          <MoreVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          const action = chosenRef.current;
          if (!action || !buttonRef.current) return;
          chosenRef.current = null;
          event.preventDefault();
          if (action === "search") onSearch?.(buttonRef.current);
          else onChoose(action, person, buttonRef.current);
        }}
      >
        {onSearch && (
          <DropdownMenuItem onSelect={() => (chosenRef.current = "search")}>
            <Search className="mr-2 h-4 w-4" />
            Search messages
          </DropdownMenuItem>
        )}
        {canMute && (
          <DropdownMenuItem
            onSelect={() =>
              setMuted({ id: person.id, name: person.username }, !muted)
            }
          >
            {muted ? (
              <Bell className="mr-2 h-4 w-4" />
            ) : (
              <BellOff className="mr-2 h-4 w-4" />
            )}
            {muted ? "Unmute messages" : "Mute messages"}
          </DropdownMenuItem>
        )}
        {isContact && (
          <DropdownMenuItem
            disabled={isSavingContact}
            onSelect={() => (chosenRef.current = "remove")}
          >
            <UserMinus className="mr-2 h-4 w-4" />
            Remove contact
          </DropdownMenuItem>
        )}
        {!isBlocked(person.id) && (
          <DropdownMenuItem
            disabled={isSaving}
            onSelect={() => (chosenRef.current = "block")}
          >
            <Ban className="mr-2 h-4 w-4" />
            Block
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => (chosenRef.current = "report")}>
          <Flag className="mr-2 h-4 w-4" />
          Report
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

interface Options {
  hasChat?: boolean; // There may be messages to report
  // The dialog was closed. `button` may be gone.
  onClosed: (button: HTMLElement) => void;
}

// The dialogs of PersonMenu. Separate, as the menu disappears with a request
// that is taken back, and what the user is writing must not.
export const usePersonDialogs = ({ hasChat = false, onClosed }: Options) => {
  const { block } = useBlocks();
  const { remove } = useContacts();
  // The person stays while the dialog fades out
  const [person, setPerson] = useState<Person | null>(null);
  const [action, setAction] = useState<PersonAction | null>(null);
  const buttonRef = useRef<HTMLElement | null>(null);
  const close = () => setAction(null);
  const handleClosed = (event: Event) => {
    event.preventDefault();
    if (buttonRef.current) onClosed(buttonRef.current);
  };

  const open: PersonMenuProps["onChoose"] = (action, person, button) => {
    buttonRef.current = button;
    setPerson(person);
    setAction(action);
  };

  const dialogs = person && (
    <>
      <AlertDialog
        open={action === "remove"}
        onOpenChange={(isOpen) => !isOpen && close()}
      >
        <AlertDialogContent onCloseAutoFocus={handleClosed}>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {person.username}?</AlertDialogTitle>
            <AlertDialogDescription>
              You can't message or call each other until one of you asks again
              and the other accepts. You both keep your chat.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => remove(person)}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={action === "block"}
        onOpenChange={(isOpen) => !isOpen && close()}
      >
        <AlertDialogContent onCloseAutoFocus={handleClosed}>
          <AlertDialogHeader>
            <AlertDialogTitle>Block {person.username}?</AlertDialogTitle>
            <AlertDialogDescription>
              They can't message or call you, and they won't be told. You can
              unblock them in Settings.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => block(person)}>
              Block
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ReportDialog
        person={person}
        hasChat={hasChat}
        isOpen={action === "report"}
        onClose={close}
        onCloseAutoFocus={handleClosed}
      />
    </>
  );

  return { open, dialogs };
};
