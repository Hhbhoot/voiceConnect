import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import SearchInput from "@/components/SearchInput";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useContacts } from "@/contexts/ContactContext";
import { useSocket } from "@/contexts/SocketContext";
import { describeError } from "@/lib/errors";
import { contactService, type FoundPerson } from "@/services/contacts";

const TYPING_PAUSE = 300;
const MIN_LENGTH = 2;

const PeopleSearch = () => {
  const navigate = useNavigate();
  const { socket } = useSocket();
  const { isSaving, add, accept, withdraw } = useContacts();
  const [text, setText] = useState("");
  const [people, setPeople] = useState<FoundPerson[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0); // Increased to search again
  const searchAgain = () => setVersion((prev) => prev + 1);
  const query = text.trim();
  const lastQueryRef = useRef("");

  useEffect(() => {
    const isNew = query !== lastQueryRef.current;
    lastQueryRef.current = query;
    if (isNew) setPeople([]);
    if (query.length < MIN_LENGTH) {
      setStatus("idle");
      return;
    }
    const controller = new AbortController();
    setStatus((prev) => (prev === "ready" && !isNew ? prev : "loading"));
    const timeout = setTimeout(
      async () => {
        try {
          const found = await contactService.search(query, controller.signal);
          if (controller.signal.aborted) return;
          setPeople(found);
          setStatus("ready");
        } catch (failure) {
          if (controller.signal.aborted) return;
          console.error("Error searching for people:", failure);
          setPeople([]);
          setError(describeError(failure));
          setStatus("error");
        }
      },
      isNew ? TYPING_PAUSE : 0,
    );
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [query, version]);

  // Someone answered while the list is open
  useEffect(() => {
    if (!socket) return;
    socket.on("contacts-changed", searchAgain);
    socket.on("blocks-changed", searchAgain);
    return () => {
      socket.off("contacts-changed", searchAgain);
      socket.off("blocks-changed", searchAgain);
    };
  }, [socket]);

  const actions = {
    none: { label: "Add", run: add },
    outgoing: { label: "Cancel request", run: withdraw },
    incoming: { label: "Accept", run: accept },
    contact: { label: "Message", run: undefined },
  };

  const press = async (person: FoundPerson) => {
    const { run } = actions[person.relation];
    if (!run) {
      navigate(`/chat?user=${person.id}`);
      return;
    }
    if (isSaving) return;
    await run(person);
    searchAgain(); // The other person may have answered already
  };

  return (
    <>
      <SearchInput
        label="Search by username"
        value={text}
        onChange={(value) => setText(value.slice(0, 30))}
      />
      <div className="h-[min(20rem,45dvh)] overflow-y-auto">
        <ul>
          {people.map((person) => (
            <li key={person.id} className="flex items-center gap-3 px-1 py-2">
              <UserAvatar user={person} />
              <span className="min-w-0 flex-1 truncate font-medium">
                {person.username}
              </span>
              {/* The same button throughout, so that it keeps the focus */}
              <Button
                size="sm"
                variant={
                  person.relation === "none" || person.relation === "incoming"
                    ? "default"
                    : "outline"
                }
                aria-label={`${actions[person.relation].label}: ${person.username}`}
                aria-disabled={isSaving}
                onClick={() => press(person)}
              >
                {actions[person.relation].label}
              </Button>
            </li>
          ))}
        </ul>
        <div
          role="status"
          className="flex flex-col items-center gap-3 px-4 text-center text-sm text-muted-foreground"
        >
          {status === "idle" && (
            <p className="py-8">
              Write at least {MIN_LENGTH} letters of a person's username.
            </p>
          )}
          {status === "loading" && <p className="py-8">Searching...</p>}
          {status === "ready" && people.length === 0 && (
            <p className="py-8">Nobody found.</p>
          )}
          {status === "error" && (
            <>
              <p className="pt-8">{error}</p>
              <Button variant="outline" size="sm" onClick={searchAgain}>
                Try again
              </Button>
            </>
          )}
        </div>
      </div>
    </>
  );
};

interface AddContactDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}

const AddContactDialog = ({
  isOpen,
  onOpenChange,
  onCloseAutoFocus,
}: AddContactDialogProps) => (
  <Dialog open={isOpen} onOpenChange={onOpenChange}>
    <DialogContent
      className="p-4 sm:max-w-md sm:p-6"
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <DialogHeader>
        <DialogTitle>Add a contact</DialogTitle>
        <DialogDescription>
          You can message and call each other once they accept.
        </DialogDescription>
      </DialogHeader>
      <PeopleSearch />
    </DialogContent>
  </Dialog>
);

export default AddContactDialog;
