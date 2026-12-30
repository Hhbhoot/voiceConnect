import UserAvatar from "@/components/UserAvatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCurrentUser } from "@/hooks/use-current-user";
import { formatDay } from "@/lib/format";
import type { Group } from "@/services/groups";

interface GroupInfoDialogProps {
  group: Group;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}

// Who is in a group
const GroupInfoDialog = ({
  group,
  isOpen,
  onOpenChange,
  onCloseAutoFocus,
}: GroupInfoDialogProps) => {
  const ownId = useCurrentUser()?.id;
  const { members } = group;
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

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[95dvh] overflow-y-auto p-4 sm:max-w-md sm:p-6"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader className="min-w-0">
          <DialogTitle className="break-words pr-6 leading-snug">
            {group.name}
          </DialogTitle>
          <DialogDescription>
            {members.length} {members.length === 1 ? "person" : "people"} ·
            Created {createdBy && `by ${createdBy}, `}
            {formatDay(group.createdAt)}
          </DialogDescription>
        </DialogHeader>
        <ul
          className="max-h-[min(24rem,55dvh)] overflow-y-auto"
          aria-label="Members"
        >
          {sorted.map((member) => (
            <li key={member.id} className="flex items-center gap-3 px-1 py-2">
              <UserAvatar user={member} />
              <span className="min-w-0 flex-1 truncate font-medium">
                {member.id === ownId ? "You" : member.username}
              </span>
              {member.isAdmin && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-highlight">
                  Admin
                </span>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
};

export default GroupInfoDialog;
