import { useEffect, useState } from "react";
import {
  Ban,
  Flag,
  MessageSquare,
  Phone,
  RotateCw,
  UserMinus,
  Video,
} from "lucide-react";
import type { PersonAction } from "@/components/PersonMenu";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBlocks } from "@/contexts/BlockContext";
import { useContacts } from "@/contexts/ContactContext";
import { useSocket } from "@/contexts/SocketContext";
import { describeCall, type CallRecord } from "@/lib/calls";
import { formatDay, formatPresence, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { authService, type User } from "@/services/auth";

const MAX_CALLS = 6;

interface ContactDetailsProps {
  person: User;
  onMessage: () => void;
  onCall: (isVideoCall: boolean) => void;
  onAction: (action: PersonAction, person: User, button: HTMLElement) => void;
}

// A contact next to the list: ways to reach them, and the last calls
const ContactDetails = ({
  person,
  onMessage,
  onCall,
  onAction,
}: ContactDetailsProps) => {
  const { isConnected } = useSocket();
  const { isSaving: isSavingBlock } = useBlocks();
  const { isSaving: isSavingContact } = useContacts();
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const ownId = authService.getCurrentUser()?.id;

  const load = async () => {
    if (!ownId) return;
    try {
      setCalls(await authService.getCallHistory(ownId));
      setStatus("ready");
    } catch (error) {
      console.error("Error loading call history:", error);
      setStatus((prev) => (prev === "ready" ? prev : "error"));
    }
  };

  // Also after reconnecting, as calls may have been missed
  useEffect(() => {
    load();
  }, [isConnected]);

  const rows = calls
    .map((call) => ({ call, ...describeCall(call, ownId) }))
    .filter(({ partner }) => partner?.id === person.id)
    .slice(0, MAX_CALLS);

  const actions = [
    {
      action: "remove" as const,
      icon: UserMinus,
      label: "Remove contact",
      disabled: isSavingContact,
    },
    {
      action: "block" as const,
      icon: Ban,
      label: "Block",
      disabled: isSavingBlock,
    },
    { action: "report" as const, icon: Flag, label: "Report", disabled: false },
  ];

  return (
    <article aria-label={person.username}>
      <div className="overflow-hidden rounded-2xl border bg-card">
        <div className="h-32 bg-[radial-gradient(circle_at_15%_0%,hsl(262_70%_55%),hsl(243_55%_38%)_55%,hsl(243_50%_24%))]" />
        <div className="flex flex-wrap items-end gap-x-5 gap-y-4 px-6 pb-6">
          <UserAvatar
            user={person}
            size="2xl"
            className="-mt-16 rounded-full ring-4 ring-card"
          />
          <div className="min-w-48 flex-1 pt-4">
            <h2 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
              {person.username}
            </h2>
            <p className="mt-0.5 flex items-center gap-2 text-sm text-muted-foreground">
              {person.isOnline && (
                <span
                  className="h-2 w-2 rounded-full bg-emerald-500"
                  aria-hidden
                />
              )}
              {formatPresence(person)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={onMessage}
              aria-label={`Message ${person.username}`}
            >
              <MessageSquare />
              Message
            </Button>
            <Button
              variant="outline"
              onClick={() => onCall(false)}
              disabled={!isConnected}
              aria-label={`Call ${person.username}`}
            >
              <Phone />
              Call
            </Button>
            <Button
              variant="outline"
              onClick={() => onCall(true)}
              disabled={!isConnected}
              aria-label={`Video call ${person.username}`}
            >
              <Video />
              Video call
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <section className="rounded-2xl border bg-card p-2">
          <h3 className="px-4 pb-2 pt-3 font-semibold">Recent calls</h3>
          {status === "loading" && (
            <div
              role="status"
              aria-label="Loading"
              className="space-y-3 px-4 pb-4 pt-1"
            >
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          )}
          {status === "error" && (
            <div className="flex items-center justify-between gap-4 px-4 pb-3">
              <p role="status" className="text-sm text-muted-foreground">
                Calls could not be loaded.
              </p>
              <Button variant="outline" size="sm" onClick={load}>
                <RotateCw />
                Try again
              </Button>
            </div>
          )}
          {status === "ready" && rows.length === 0 && (
            <p className="px-4 pb-4 text-sm text-muted-foreground">
              No recent calls with {person.username}.
            </p>
          )}
          <ul>
            {rows.map(({ call, isMissed, Icon, direction, text }) => (
              <li key={call.id} className="flex items-center gap-4 px-4 py-2.5">
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                    isMissed
                      ? "bg-destructive/10 text-destructive"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {direction ? `${direction} call` : text}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {call.type === "video" ? "Video" : "Voice"} ·{" "}
                    {formatDay(call.createdAt)}, {formatTime(call.createdAt)}
                  </span>
                </span>
                {direction && (
                  <span className="text-sm tabular-nums text-muted-foreground">
                    {text}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border bg-card p-2">
          <h3 className="px-4 pb-2 pt-3 font-semibold">Manage</h3>
          {actions.map(({ action, icon: Icon, label, disabled }) => (
            <button
              key={action}
              type="button"
              disabled={disabled}
              onClick={(event) => onAction(action, person, event.currentTarget)}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-4 py-2.5 text-left text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50",
                action !== "remove" && "text-destructive",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
            </button>
          ))}
        </section>
      </div>
    </article>
  );
};

export default ContactDetails;
