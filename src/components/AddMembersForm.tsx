import { useEffect, useRef, useState } from "react";
import { Users } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import PeoplePicker from "@/components/PeoplePicker";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { useGroups } from "@/contexts/GroupContext";
import { useContactList } from "@/hooks/use-contact-list";
import { describeError } from "@/lib/errors";
import { describeRefused } from "@/lib/groups";
import {
  MAX_GROUP_MEMBERS,
  MembersRefusedError,
  groupService,
  type Group,
} from "@/services/groups";

interface AddMembersFormProps {
  group: Group;
  onDone: () => void;
}

const AddMembersForm = ({ group, onDone }: AddMembersFormProps) => {
  const { toast } = useToast();
  const { update, reload } = useGroups();
  const { contacts, hasFailed, load } = useContactList();
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const isOpenRef = useRef(true);
  useEffect(() => {
    isOpenRef.current = true;
    return () => {
      isOpenRef.current = false;
    };
  }, []);

  const isMember = (id: string) => group.members.some((m) => m.id === id);
  const people = contacts?.filter(({ id }) => !isMember(id));
  // Someone else may have added them meanwhile
  const added = chosen.filter((id) => !isMember(id));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    if (added.length === 0) {
      setError("Choose at least one person.");
      return;
    }
    setError("");
    setIsSaving(true);
    try {
      update(await groupService.addMembers(group.id, added));
      if (isOpenRef.current) onDone();
    } catch (failure) {
      console.error("Error adding members:", failure);
      const text =
        failure instanceof MembersRefusedError
          ? describeRefused(failure.ids, contacts)
          : describeError(failure);
      setError(text);
      setIsSaving(false);
      reload(); // Only the answer may have been lost
      if (!isOpenRef.current) {
        toast({
          title: `Nobody was added to "${group.name}"`,
          description: text,
          variant: "destructive",
        });
      }
    }
  };

  if (hasFailed || people?.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title={hasFailed ? "Contacts could not be loaded" : "Nobody to add"}
        description={
          hasFailed
            ? "Check your connection and try again."
            : "All your contacts are in this group."
        }
      >
        <Button variant="outline" onClick={hasFailed ? load : onDone}>
          {hasFailed ? "Try again" : "Back"}
        </Button>
      </EmptyState>
    );
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <PeoplePicker
        people={people}
        chosen={added}
        onToggle={(id) => {
          setError("");
          setChosen((prev) =>
            prev.includes(id) ? prev.filter((o) => o !== id) : [...prev, id],
          );
        }}
        limit={MAX_GROUP_MEMBERS - group.members.length}
      />
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {error}
      </p>
      <DialogFooter className="gap-2 sm:space-x-0">
        <Button type="button" variant="outline" onClick={onDone}>
          Back
        </Button>
        <Button type="submit" aria-disabled={isSaving}>
          {isSaving ? "Adding..." : "Add to group"}
        </Button>
      </DialogFooter>
    </form>
  );
};

export default AddMembersForm;
