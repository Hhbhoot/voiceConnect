import { useEffect, useRef, useState } from "react";
import GroupAvatar from "@/components/GroupAvatar";
import PhotoField from "@/components/PhotoField";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { useGroups } from "@/contexts/GroupContext";
import { describeError } from "@/lib/errors";
import {
  MAX_GROUP_NAME_LENGTH,
  groupService,
  type Group,
} from "@/services/groups";

interface EditGroupFormProps {
  group: Group;
  isSavingPhoto: boolean;
  onSavingPhoto: (isSaving: boolean) => void;
  onDone: () => void;
}

const EditGroupForm = ({
  group,
  isSavingPhoto,
  onSavingPhoto,
  onDone,
}: EditGroupFormProps) => {
  const { toast } = useToast();
  const { update, reload } = useGroups();
  // Until the user types, it follows what another admin changes
  const [typedName, setName] = useState<string>();
  const name = typedName ?? group.name;
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isOpenRef = useRef(true);
  useEffect(() => {
    isOpenRef.current = true;
    return () => {
      isOpenRef.current = false;
    };
  }, []);

  // Without an answer the change may have been saved
  const change = async (
    action: () => Promise<Group>,
    isSaved: (group: Group) => boolean,
  ) => {
    try {
      update(await action());
    } catch (error) {
      const groups = error instanceof TypeError ? await reload() : null;
      const current = groups?.find(({ id }) => id === group.id);
      if (!current || !isSaved(current)) throw error;
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    const newName = name.trim();
    if (!newName) {
      setError("Give the group a name.");
      inputRef.current?.focus();
      return;
    }
    if (newName === group.name) return onDone();
    setError("");
    setIsSaving(true);
    try {
      await change(
        () => groupService.rename(group.id, newName),
        (saved) => saved.name === newName,
      );
      if (isOpenRef.current) onDone();
    } catch (failure) {
      console.error("Error renaming group:", failure);
      const text = describeError(failure);
      setError(text);
      setIsSaving(false);
      if (!isOpenRef.current) {
        toast({
          title: `"${group.name}" was not renamed`,
          description: text,
          variant: "destructive",
        });
      }
    }
  };

  return (
    <form onSubmit={save} className="flex min-w-0 flex-col gap-4" noValidate>
      <PhotoField
        name="Group photo"
        avatar={<GroupAvatar group={group} size="xl" />}
        hasPhoto={!!group.avatar}
        isSaving={isSavingPhoto}
        onSavingChange={onSavingPhoto}
        onSave={(photo) =>
          change(
            () => groupService.setPhoto(group.id, photo),
            (saved) => !!saved.avatar && saved.avatar !== group.avatar,
          )
        }
        onRemove={() =>
          change(
            () => groupService.removePhoto(group.id),
            (saved) => !saved.avatar,
          )
        }
      />
      <div className="space-y-2">
        <Label htmlFor="new-group-name">Group name</Label>
        <Input
          ref={inputRef}
          id="new-group-name"
          value={name}
          onChange={(event) => {
            setError("");
            setName(event.target.value);
          }}
          maxLength={MAX_GROUP_NAME_LENGTH}
          autoComplete="off"
          enterKeyHint="done"
          aria-invalid={!!error}
          aria-describedby="new-group-name-error"
        />
        <p
          id="new-group-name-error"
          role="alert"
          className="text-sm text-destructive empty:hidden"
        >
          {error}
        </p>
      </div>
      <DialogFooter className="gap-2 sm:space-x-0">
        <Button type="button" variant="outline" onClick={onDone}>
          Back
        </Button>
        <Button type="submit" aria-disabled={isSaving}>
          {isSaving ? "Saving..." : "Save name"}
        </Button>
      </DialogFooter>
    </form>
  );
};

export default EditGroupForm;
