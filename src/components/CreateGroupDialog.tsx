import { useEffect, useRef, useState } from "react";
import { Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import EmptyState from "@/components/EmptyState";
import PeoplePicker from "@/components/PeoplePicker";
import { Button } from "@/components/ui/button";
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
import { useContactList } from "@/hooks/use-contact-list";
import { describeError } from "@/lib/errors";
import { describeRefused } from "@/lib/groups";
import { createId } from "@/lib/utils";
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
  const { put } = useGroups();
  const { contacts, hasFailed, load } = useContactList();
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  // Kept for a retry: the answer to the first attempt may have been lost
  const attemptRef = useRef({ key: "", clientId: "" });

  const isOpenRef = useRef(true);
  useEffect(() => {
    isOpenRef.current = true;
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
      put(group);
      if (isOpenRef.current) onCreated(group.id);
    } catch (failure) {
      console.error("Error creating group:", failure);
      const text =
        failure instanceof MembersRefusedError
          ? describeRefused(failure.ids, contacts)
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
      <PeoplePicker
        people={contacts}
        chosen={chosen}
        onToggle={toggle}
        limit={MAX_OTHERS}
      />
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
