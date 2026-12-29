import { PhoneIncoming, PhoneMissed, PhoneOutgoing } from "lucide-react";
import { formatDuration } from "@/lib/format";

export interface Participant {
  id: string;
  username: string;
  avatar: string;
}

export interface CallRecord {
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
export const describeCall = (call: CallRecord, ownId?: string) => {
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
