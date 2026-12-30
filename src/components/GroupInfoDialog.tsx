import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BellOff,
  LogOut,
  MoreVertical,
  Pencil,
  ShieldCheck,
  ShieldOff,
  UserMinus,
  UserPlus,
} from "lucide-react";
import AddMembersForm from "@/components/AddMembersForm";
import EditGroupForm from "@/components/EditGroupForm";
import GroupAvatar from "@/components/GroupAvatar";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/use-toast";
import { useGroups } from "@/contexts/GroupContext";
import { useMutes } from "@/contexts/MuteContext";
import { useCurrentUser } from "@/hooks/use-current-user";
import { describeError } from "@/lib/errors";
import { formatDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  MAX_GROUP_MEMBERS,
  groupService,
  type Group,
  type GroupMember,
} from "@/services/groups";

const DOUBLE_CLICK_TIME = 400; // In milliseconds

interface GroupInfoDialogProps {
  group: Group;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onLeft: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

// Who is in a group. Admins change it here, and everyone can leave.
const GroupInfoDialog = ({
  group,
  isOpen,
  onOpenChange,
  onLeft,
  onCloseAutoFocus,
}: GroupInfoDialogProps) => {
  const { toast } = useToast();
  const { update, reload } = useGroups();
  const { isMuted, setMuted } = useMutes();
  const ownId = useCurrentUser()?.id;
  const { members } = group;
  const isAdmin = members.some((m) => m.id === ownId && m.isAdmin);
  const [isAdding, setIsAdding] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isSavingPhoto, setIsSavingPhoto] = useState(false); // Goes on after "Back"
  const [isSaving, setIsSaving] = useState(false);
  // Everything happens in this window: with a menu or a question on top of it,
  // the page can stay locked when both go at once
  const [managedId, setManagedId] = useState<string | null>(null);
  const managed = members.find((m) => m.id === managedId);
  // The person to remove, or the user who wants to leave
  const [leaving, setLeaving] = useState<GroupMember | null>(null);

  // Next time it starts with the members. Someone who is no longer an admin can
  // only go on leaving.
  useEffect(() => {
    if (isOpen && isAdmin) return;
    setIsAdding(false);
    setIsEditing(false);
    setManagedId(null);
    setLeaving((prev) => (isOpen && prev?.id === ownId ? prev : null));
  }, [isOpen, isAdmin]);

  // The second click of a double click must not press what has just appeared in
  // the same place, such as the answer to a question, or close the window
  const view = leaving
    ? `leaving ${leaving.id}`
    : (managed?.id ??
      (isAdding ? "adding" : isEditing ? "editing" : "members"));
  const changedAtRef = useRef(0);
  useLayoutEffect(() => {
    changedAtRef.current = performance.now();
  }, [isOpen, view]);
  const ignoreDoubleClick = (event: Event | React.MouseEvent) => {
    if (performance.now() - changedAtRef.current > DOUBLE_CLICK_TIME) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const creator = members.find(({ id }) => id === group.createdBy);
  const createdBy =
    creator && (creator.id === ownId ? "you" : creator.username);
  // The user first, then the admins
  const sorted = [...members].sort(
    (a, b) =>
      Number(b.id === ownId) - Number(a.id === ownId) ||
      Number(b.isAdmin) - Number(a.isAdmin) ||
      a.username.localeCompare(b.username),
  );

  const run = async (title: string, action: () => Promise<void>) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await action();
    } catch (error) {
      console.error(`${title}:`, error);
      toast({
        title,
        description: describeError(error),
        variant: "destructive",
      });
      reload(); // It may have changed meanwhile
    } finally {
      setIsSaving(false);
    }
  };

  const setAdmin = ({ id, username }: GroupMember, isAdmin: boolean) =>
    run(`${username} was not changed`, async () => {
      update(await groupService.setAdmin(group.id, id, isAdmin));
      // The user may have gone on to someone else
      setManagedId((prev) => (prev === id ? null : prev));
    });

  const isOwnLeaving = leaving?.id === ownId;
  const confirm = ({ id, username }: GroupMember) =>
    run(
      isOwnLeaving
        ? "You are still in this group"
        : `${username} was not removed`,
      async () => {
        await groupService.removeMember(group.id, id);
        if (isOwnLeaving) {
          onLeft();
          return;
        }
        await reload();
        setManagedId((prev) => (prev === id ? null : prev));
        setLeaving((prev) => (prev?.id === id ? null : prev));
      },
    );

  const others = members.filter((m) => m.id !== ownId);
  const leaveText =
    others.length === 0
      ? "You are the only one left, so the group and its messages are deleted."
      : isAdmin && !others.some((m) => m.isAdmin)
        ? `You no longer see its messages. ${others[0].username} becomes the admin.`
        : "You no longer see its messages. An admin can add you again.";
  const isFull = members.length >= MAX_GROUP_MEMBERS;

  const title = leaving
    ? isOwnLeaving
      ? `Leave "${group.name}"?`
      : `Remove ${leaving.username}?`
    : managed
      ? managed.username
      : isAdding
        ? "Add people"
        : isEditing
          ? "Edit group"
          : group.name;
  const count = `${members.length} ${members.length === 1 ? "person" : "people"}`;
  const description = leaving
    ? isOwnLeaving
      ? leaveText
      : "They no longer see the messages of this group. What they wrote stays."
    : managed
      ? `${managed.isAdmin ? "Admin" : "Member"} of ${group.name}`
      : isAdding
        ? "They see the messages from now on, not the earlier ones."
        : isEditing
          ? "Everyone in the group sees its name and photo."
          : `${count} · Created ${createdBy ? `by ${createdBy}, ` : ""}${formatDay(group.createdAt)}`;

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[95dvh] overflow-y-auto p-4 outline-none sm:max-w-md sm:p-6"
        onClickCapture={ignoreDoubleClick}
        onInteractOutside={ignoreDoubleClick}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <div className="flex min-w-0 items-center gap-4">
          {view === "members" && (
            <span className="shrink-0 tight:hidden">
              <GroupAvatar group={group} size="lg" />
            </span>
          )}
          <DialogHeader
            className={cn("min-w-0 flex-1", view === "members" && "text-left")}
          >
            <DialogTitle className="break-words pr-6 leading-snug">
              {title}
            </DialogTitle>
            <DialogDescription className="break-words">
              {description}
            </DialogDescription>
          </DialogHeader>
        </div>
        {leaving ? (
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button
              variant="outline"
              className={cn(isSaving && "opacity-50")}
              aria-disabled={isSaving}
              onClick={() => !isSaving && setLeaving(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              className={cn(isSaving && "opacity-50")}
              aria-disabled={isSaving}
              onClick={() => confirm(leaving)}
            >
              {isOwnLeaving ? "Leave" : "Remove"}
            </Button>
          </DialogFooter>
        ) : managed ? (
          <div className="flex flex-col gap-2">
            <Button
              variant="outline"
              className={cn(isSaving && "opacity-50")}
              aria-disabled={isSaving}
              onClick={() => setAdmin(managed, !managed.isAdmin)}
            >
              {managed.isAdmin ? <ShieldOff /> : <ShieldCheck />}
              {managed.isAdmin ? "Dismiss as admin" : "Make admin"}
            </Button>
            <Button
              variant="outline"
              className="h-auto min-h-10 whitespace-normal text-destructive hover:text-destructive"
              onClick={() => setLeaving(managed)}
            >
              <UserMinus />
              Remove from group
            </Button>
            <Button variant="ghost" onClick={() => setManagedId(null)}>
              Back
            </Button>
          </div>
        ) : isAdding ? (
          <AddMembersForm group={group} onDone={() => setIsAdding(false)} />
        ) : isEditing ? (
          <EditGroupForm
            group={group}
            isSavingPhoto={isSavingPhoto}
            onSavingPhoto={setIsSavingPhoto}
            onDone={() => setIsEditing(false)}
          />
        ) : (
          <>
            {isAdmin && (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(9.5rem,100%),1fr))] gap-2">
                <Button variant="outline" onClick={() => setIsEditing(true)}>
                  <Pencil />
                  Edit group
                </Button>
                <Button
                  variant="outline"
                  disabled={isFull}
                  onClick={() => setIsAdding(true)}
                >
                  <UserPlus />
                  {isFull ? `Full, ${MAX_GROUP_MEMBERS} people` : "Add people"}
                </Button>
              </div>
            )}
            <ul
              className="max-h-[min(24rem,45dvh)] overflow-y-auto"
              aria-label="Members"
            >
              {sorted.map((member) => (
                <li
                  key={member.id}
                  className="flex min-h-14 items-center gap-3 pl-1 tight:py-2"
                >
                  <UserAvatar user={member} />
                  <div className="flex min-w-0 flex-1 items-center gap-x-3 tight:flex-wrap">
                    <span className="min-w-0 flex-1 truncate font-medium tight:flex-auto tight:basis-full tight:whitespace-normal tight:break-words">
                      {member.id === ownId ? "You" : member.username}
                    </span>
                    {member.isAdmin && (
                      <span
                        className={cn(
                          "shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-highlight",
                          // In line with those of the others, who have a button
                          isAdmin &&
                            member.id === ownId &&
                            "mr-[3.25rem] tight:mr-0",
                        )}
                      >
                        Admin
                      </span>
                    )}
                  </div>
                  {isAdmin && member.id !== ownId && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0 text-muted-foreground"
                      aria-label={`Options for ${member.username}`}
                      onClick={() => setManagedId(member.id)}
                    >
                      <MoreVertical />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex min-h-11 items-center justify-between gap-4 border-t pt-4 tight:flex-wrap">
              <Label
                htmlFor="mute-group"
                className="flex items-center gap-2 leading-normal"
              >
                <BellOff className="h-4 w-4 shrink-0" aria-hidden />
                Mute messages
              </Label>
              <Switch
                id="mute-group"
                checked={isMuted(group.id)}
                onCheckedChange={(checked) => setMuted(group, checked)}
              />
            </div>
            <Button
              variant="outline"
              className="h-auto min-h-10 whitespace-normal text-destructive hover:text-destructive"
              onClick={() =>
                setLeaving(members.find((m) => m.id === ownId) ?? null)
              }
            >
              <LogOut />
              Leave group
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default GroupInfoDialog;
