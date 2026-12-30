import { useEffect, useRef, useState } from "react";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSocket } from "@/contexts/SocketContext";
import { describeMessage, type Message } from "@/lib/messages";
import { groupService, type Group, type Readers } from "@/services/groups";

const RELOAD_DELAY = 300; // In milliseconds. Many can read a message at once.

interface PeopleProps {
  title: string;
  group: Group;
  ownId?: string;
  people: { id: string; emoji?: string }[];
}

const People = ({ title, group, ownId, people }: PeopleProps) => (
  <section>
    <h3 className="text-sm font-semibold text-muted-foreground">
      {title} ({people.length})
    </h3>
    <ul>
      {people.map(({ id, emoji }) => {
        const member = group.members.find((m) => m.id === id);
        const name = member?.username ?? "Someone who left";
        return (
          <li key={id} className="flex items-center gap-3 py-1.5 pl-1">
            <UserAvatar user={member ?? { username: name }} size="sm" />
            <span className="min-w-0 flex-1 truncate">
              {id === ownId ? "You" : name}
            </span>
            {emoji && <span className="text-xl">{emoji}</span>}
          </li>
        );
      })}
    </ul>
  </section>
);

interface MessageInfoDialogProps {
  message: Message | null; // The dialog is open while there is one
  group: Group;
  ownId?: string;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

// Who reacted to a message in a group and, for the user's own, who has read it
const MessageInfoDialog = ({
  message,
  group,
  ownId,
  onClose,
  onCloseAutoFocus,
}: MessageInfoDialogProps) => {
  // Stays while the dialog fades out
  const [shown, setShown] = useState<Message | null>(null);
  const [readers, setReaders] = useState<Readers>();
  const [hasFailed, setHasFailed] = useState(false);
  const messageId = message?.id;
  const isOwn = shown?.senderId === ownId;
  const requestRef = useRef(0); // Only the newest answer counts

  const load = async (id: string, isReload = false) => {
    const request = ++requestRef.current;
    if (!isReload) setReaders(undefined);
    setHasFailed(false);
    try {
      const loaded = await groupService.getReaders(group.id, id);
      if (request === requestRef.current) setReaders(loaded);
    } catch (error) {
      console.error("Error loading readers:", error);
      if (request === requestRef.current) setHasFailed(true);
    }
  };

  // Someone read it, joined or left while the window is open, or this may have
  // been missed without a connection
  const { socket, isConnected } = useSocket();
  const wasConnectedRef = useRef(isConnected);
  useEffect(() => {
    const isBack = isConnected && !wasConnectedRef.current;
    wasConnectedRef.current = isConnected;
    if (!socket || !messageId || message?.senderId !== ownId) return;
    let timeout: ReturnType<typeof setTimeout>;
    const reload = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => load(messageId, true), RELOAD_DELAY);
    };
    const handleRead = ({ groupId }: { groupId: string }) => {
      if (groupId === group.id) reload();
    };
    if (isBack) reload();
    socket.on("group-messages-read", handleRead);
    socket.on("groups-changed", reload);
    return () => {
      clearTimeout(timeout);
      socket.off("group-messages-read", handleRead);
      socket.off("groups-changed", reload);
    };
  }, [socket, isConnected, messageId, group.id]);

  useEffect(() => {
    if (message) setShown(message);
  }, [message]);
  useEffect(() => {
    if (message && message.senderId === ownId) load(message.id);
  }, [messageId]);

  // Someone who left is not listed, also before the server has answered
  const membersOf = (ids: string[] = []) =>
    ids
      .filter((id) => group.members.some((m) => m.id === id))
      .map((id) => ({ id }));
  const readBy = membersOf(readers?.readBy);
  const others = membersOf(readers?.others);

  const reactions = (shown?.reactions ?? []).flatMap(({ userId, emoji }) =>
    emoji ? [{ id: userId, emoji }] : [],
  );

  return (
    <Dialog open={message !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[95dvh] overflow-y-auto p-4 sm:max-w-sm sm:p-6"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader className="min-w-0">
          <DialogTitle className="px-6 tight:leading-snug sm:pl-0">
            Message info
          </DialogTitle>
          <DialogDescription className="break-words">
            {shown && describeMessage(shown)}
          </DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-4">
          {reactions.length > 0 && (
            <People
              title="Reactions"
              group={group}
              ownId={ownId}
              people={reactions}
            />
          )}
          {!isOwn && reactions.length === 0 && (
            <p className="text-sm text-muted-foreground">
              There are no reactions any more.
            </p>
          )}
          {isOwn && !readers && !hasFailed && (
            <p role="status" className="text-sm text-muted-foreground">
              Loading who has read it...
            </p>
          )}
          {isOwn && !readers && hasFailed && (
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              Who has read it could not be loaded.
              <Button
                variant="outline"
                size="sm"
                onClick={() => load(shown!.id)}
              >
                Try again
              </Button>
            </div>
          )}
          {isOwn && readers?.areReceiptsOff && (
            <p className="text-sm text-muted-foreground">
              You turned off read receipts in Settings, so you can't see who has
              read this message.
            </p>
          )}
          {isOwn && readers && !readers.areReceiptsOff && (
            <>
              {readBy.length + others.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nobody else in this group can see this message.
                </p>
              ) : (
                <People title="Read by" group={group} people={readBy} />
              )}
              {others.length > 0 && (
                <div>
                  <People title="Not read yet" group={group} people={others} />
                  <p className="mt-1 text-xs text-muted-foreground">
                    People who don't share read receipts are listed here too.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default MessageInfoDialog;
