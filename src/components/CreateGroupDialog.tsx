import { useEffect, useRef, useState } from "react";
import { Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import EmptyState from "@/components/EmptyState";
import SearchInput from "@/components/SearchInput";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { useGroups } from "@/contexts/GroupContext";
import { describeError } from "@/lib/errors";
import { createId } from "@/lib/utils";
import { authService, type User } from "@/services/auth";
import {
  MAX_GROUP_MEMBERS,
  MAX_GROUP_NAME_LENGTH,
  MembersRefusedError,
  groupService,
} from "@/services/groups";

const MAX_OTHERS = MAX_GROUP_MEMBERS - 1; // The user is in it too

interface CreateGroupFormProps {
  onCreated: (groupId: string) => void; // Not if the dialog was closed meanwhile
}

const CreateGroupForm = ({ onCreated }: CreateGroupFormProps) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { add } = useGroups();
  const [contacts, setContacts] = useState<User[]>();
  const [hasFailed, setHasFailed] = useState(false);
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  // Kept for a retry: the answer to the first attempt may have been lost
  const attemptRef = useRef({ key: "", clientId: "" });

  const load = async () => {
    setHasFailed(false);
    try {
      const people = await authService.getUsers();
      setContacts(people.sort((a, b) => a.username.localeCompare(b.username)));
    } catch (failure) {
      console.error("Error loading contacts:", failure);
      setHasFailed(true);
    }
  };
  const isOpenRef = useRef(true);
  useEffect(() => {
    isOpenRef.current = true;
    load();
    return () => {
      isOpenRef.current = false;
    };
  }, []);

  const toggle = (id: string) => {
    setError("");
    setChosen((prev) =>
      prev.includes(id) ? prev.filter((other) => other !== id) : [...prev, id],
    );
  };

  const describeRefused = ({ ids }: MembersRefusedError) => {
    const names = (contacts ?? [])
      .filter((person) => ids.includes(person.id))
      .map((person) => person.username);
    return names.length > 0
      ? `You cannot add ${names.join(", ")} to a group.`
      : "Some of these people cannot be added to a group.";
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    if (!name.trim()) {
      setError("Give the group a name.");
      nameRef.current?.focus();
      return;
    }
    if (chosen.length === 0) {
      setError("Choose at least one person.");
      return;
    }
    const key = JSON.stringify([name.trim(), [...chosen].sort()]);
    if (attemptRef.current.key !== key) {
      attemptRef.current = { key, clientId: createId() };
    }
    setError("");
    setIsSaving(true);
    try {
      const group = await groupService.create({
        name: name.trim(),
        memberIds: chosen,
        clientId: attemptRef.current.clientId,
      });
      add(group);
      if (isOpenRef.current) onCreated(group.id);
    } catch (failure) {
      console.error("Error creating group:", failure);
      const text =
        failure instanceof MembersRefusedError
          ? describeRefused(failure)
          : describeError(failure);
      setError(text);
      if (!isOpenRef.current) {
        toast({
          title: `Group "${name.trim()}" was not created`,
          description: text,
          variant: "destructive",
        });
      }
      setIsSaving(false);
    }
  };

  if (hasFailed) {
    return (
      <EmptyState
        icon={Users}
        title="Contacts could not be loaded"
        description="Check your connection and try again."
      >
        <Button variant="outline" onClick={load}>
          Try again
        </Button>
      </EmptyState>
    );
  }
  if (contacts?.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title="No contacts yet"
        description="Add someone as a contact first. Then you can create a group with them."
      >
        <Button variant="outline" onClick={() => navigate("/dashboard")}>
          Go to contacts
        </Button>
      </EmptyState>
    );
  }

  const text = query.trim().toLowerCase();
  const matches = (contacts ?? []).filter((person) =>
    person.username.toLowerCase().includes(text),
  );
  const isFull = chosen.length >= MAX_OTHERS;

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <div className="space-y-2">
        <Label htmlFor="group-name">Group name</Label>
        <Input
          ref={nameRef}
          id="group-name"
          value={name}
          onChange={(event) => {
            setError("");
            setName(event.target.value);
          }}
          maxLength={MAX_GROUP_NAME_LENGTH}
          autoComplete="off"
          enterKeyHint="done"
        />
      </div>
      <div className="min-w-0 space-y-2">
        <p className="flex justify-between gap-2 text-sm font-medium">
          People
          <span
            className="font-normal text-muted-foreground"
            aria-live="polite"
          >
            {isFull
              ? `${chosen.length} chosen, the most`
              : `${chosen.length} chosen`}
          </span>
        </p>
        {/* Enter in the search must not create the group already */}
        <div
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        >
          <SearchInput
            label="Search contacts"
            value={query}
            onChange={setQuery}
          />
        </div>
        <ul className="relative h-[min(16rem,32dvh)] overflow-y-auto">
          {!contacts && (
            <li className="py-8 text-center text-sm text-muted-foreground">
              Loading contacts...
            </li>
          )}
          {contacts && matches.length === 0 && (
            <li className="py-8 text-center text-sm text-muted-foreground">
              Nobody found.
            </li>
          )}
          {matches.map((person) => {
            const isChosen = chosen.includes(person.id);
            const isDisabled = isFull && !isChosen;
            return (
              <li key={person.id}>
                <Label
                  htmlFor={`member-${person.id}`}
                  className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-base hover:bg-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
                >
                  <UserAvatar user={person} />
                  <span className="min-w-0 flex-1 truncate leading-normal">
                    {person.username}
                  </span>
                  <Checkbox
                    id={`member-${person.id}`}
                    checked={isChosen}
                    disabled={isDisabled}
                    onCheckedChange={() => toggle(person.id)}
                    className="h-5 w-5"
                  />
                </Label>
              </li>
            );
          })}
        </ul>
      </div>
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {error}
      </p>
      <DialogFooter>
        <Button type="submit" aria-disabled={isSaving}>
          {isSaving ? "Creating..." : "Create group"}
        </Button>
      </DialogFooter>
    </form>
  );
};

interface CreateGroupDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onFocusBack: () => void; // Closed without a new group
}

const CreateGroupDialog = ({
  isOpen,
  onOpenChange,
  onFocusBack,
}: CreateGroupDialogProps) => {
  const navigate = useNavigate();
  const createdIdRef = useRef<string>();

  // The group opens once the dialog no longer holds the focus
  const handleClosed = (event: Event) => {
    event.preventDefault();
    const id = createdIdRef.current;
    createdIdRef.current = undefined;
    if (id) navigate(`/group?id=${id}`, { state: { isNew: true } });
    else onFocusBack();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[95dvh] overflow-y-auto p-4 sm:max-w-md sm:p-6"
        onCloseAutoFocus={handleClosed}
      >
        <DialogHeader>
          <DialogTitle>New group</DialogTitle>
          <DialogDescription>
            Everyone in the group sees its messages, and who is in it.
          </DialogDescription>
        </DialogHeader>
        <CreateGroupForm
          onCreated={(id) => {
            createdIdRef.current = id;
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
};

export default CreateGroupDialog;
