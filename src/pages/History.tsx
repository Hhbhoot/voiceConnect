import { useEffect, useState } from "react";
import {
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  RotateCw,
  Video,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import EmptyState from "@/components/EmptyState";
import IconButton from "@/components/IconButton";
import ListSkeleton from "@/components/ListSkeleton";
import PageHeader from "@/components/PageHeader";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBlocks } from "@/contexts/BlockContext";
import { useSocket } from "@/contexts/SocketContext";
import { formatDay, formatDuration, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { authService } from "@/services/auth";

interface Participant {
  id: string;
  username: string;
  avatar: string;
}

interface CallRecord {
  id: string;
  caller: Participant | null; // null if the account was deleted
  recipient: Participant | null;
  status:
    | "initiated"
    | "ringing"
    | "answered"
    | "ended"
    | "missed"
    | "rejected"
    | "failed";
  type: "voice" | "video";
  duration: number;
  createdAt: string;
}

// How a call looks from this user's side
const describe = (call: CallRecord, ownId?: string) => {
  const isOutgoing = call.caller?.id === ownId;
  const partner = isOutgoing ? call.recipient : call.caller;
  const wasAnswered = call.status === "answered" || call.status === "ended";

  if (wasAnswered) {
    return {
      partner,
      isMissed: false,
      Icon: isOutgoing ? PhoneOutgoing : PhoneIncoming,
      direction: isOutgoing ? "Outgoing" : "Incoming",
      text: formatDuration(call.duration),
    };
  }
  if (isOutgoing) {
    return {
      partner,
      isMissed: false,
      Icon: PhoneOutgoing,
      text: call.status === "rejected" ? "Declined" : "No answer",
    };
  }
  const isDeclined = call.status === "rejected";
  return {
    partner,
    isMissed: !isDeclined,
    Icon: PhoneMissed,
    text: isDeclined ? "Declined by you" : "Missed",
  };
};

const History = () => {
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [filter, setFilter] = useState("all");
  const { socket, isConnected } = useSocket();
  const { isBlocked } = useBlocks();
  const navigate = useNavigate();
  const ownId = authService.getCurrentUser()?.id;

  const load = async () => {
    if (!ownId) return;
    // Keep showing calls that were loaded before
    setStatus((prev) => (prev === "ready" ? prev : "loading"));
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

  // Someone may have deleted their account
  useEffect(() => {
    if (!socket) return;
    socket.on("contacts-changed", load);
    return () => {
      socket.off("contacts-changed", load);
    };
  }, [socket]);

  const callBack = (user: Participant, isVideoCall: boolean) =>
    navigate("/call", {
      state: { targetUser: user, isIncoming: false, isVideoCall },
    });

  const rows = calls
    .map((call) => ({ call, ...describe(call, ownId) }))
    .filter((row) => filter === "all" || row.isMissed);
  // Newest first, as they come from the server
  const days: { day: string; rows: typeof rows }[] = [];
  for (const row of rows) {
    const day = formatDay(row.call.createdAt);
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1)!.rows.push(row);
  }

  return (
    <>
      <PageHeader title="Calls">
        <Tabs value={filter} onValueChange={setFilter}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="missed">Missed</TabsTrigger>
          </TabsList>
        </Tabs>
      </PageHeader>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[100rem] px-4 py-6 sm:px-6">
          {status === "loading" && (
            <div className="rounded-lg border bg-card">
              <ListSkeleton />
            </div>
          )}
          {status === "error" && (
            <EmptyState
              icon={Phone}
              title="Calls could not be loaded"
              description="Check your connection and try again."
            >
              <Button variant="outline" onClick={load}>
                <RotateCw />
                Try again
              </Button>
            </EmptyState>
          )}
          {status === "ready" && rows.length === 0 && (
            <EmptyState
              icon={Phone}
              title={filter === "all" ? "No calls yet" : "No missed calls"}
              description={
                filter === "all"
                  ? "Calls you make and receive appear here."
                  : undefined
              }
            >
              {filter === "all" && (
                <Button
                  variant="outline"
                  onClick={() => navigate("/dashboard")}
                >
                  View contacts
                </Button>
              )}
            </EmptyState>
          )}
          {status === "ready" &&
            rows.length > 0 &&
            days.map(({ day, rows }) => (
              <section key={day} className="mb-6">
                <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">
                  {day}
                </h2>
                <ul className="rounded-lg border bg-card p-1.5">
                  {rows.map(
                    ({ call, partner, isMissed, Icon, direction, text }) => (
                      <li
                        key={call.id}
                        className="flex items-center gap-3 rounded-md py-2.5 pl-3 pr-1 transition-colors hover:bg-accent/70 sm:pr-2"
                      >
                        <UserAvatar user={partner} />
                        {/* Next to each other where there is room */}
                        <div className="min-w-0 flex-1 lg:grid lg:grid-cols-2 lg:items-center lg:gap-6">
                          <p
                            className={cn(
                              "truncate font-medium",
                              isMissed && "text-destructive",
                            )}
                          >
                            {partner?.username ?? "Deleted account"}
                          </p>
                          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <Icon
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden
                            />
                            <span className="truncate">
                              {call.type === "video" && "Video · "}
                              {/* On phones only the arrow, to leave room for the length */}
                              {direction && (
                                <span className="sr-only sm:not-sr-only">
                                  {direction} ·{" "}
                                </span>
                              )}
                              {text}
                            </span>
                          </p>
                        </div>
                        <p className="shrink-0 text-right text-sm tabular-nums text-muted-foreground">
                          {formatTime(call.createdAt)}
                        </p>
                        {partner && isBlocked(partner.id) && (
                          <p className="pr-2 text-sm font-medium text-muted-foreground sm:pr-1">
                            Blocked
                          </p>
                        )}
                        {partner && !isBlocked(partner.id) && (
                          <div className="flex">
                            <IconButton
                              label={`Call ${partner.username}`}
                              onClick={() => callBack(partner, false)}
                              disabled={!isConnected}
                              className="text-muted-foreground"
                            >
                              <Phone />
                            </IconButton>
                            <IconButton
                              label={`Video call ${partner.username}`}
                              onClick={() => callBack(partner, true)}
                              disabled={!isConnected}
                              className="hidden text-muted-foreground sm:inline-flex"
                            >
                              <Video />
                            </IconButton>
                          </div>
                        )}
                      </li>
                    ),
                  )}
                </ul>
              </section>
            ))}
        </div>
      </div>
    </>
  );
};

export default History;
