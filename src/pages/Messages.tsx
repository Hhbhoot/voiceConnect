import { MessageSquare } from "lucide-react";
import { Outlet, useLocation } from "react-router-dom";
import ConversationList from "@/components/ConversationList";
import EmptyState from "@/components/EmptyState";
import { useOpenGroupId } from "@/contexts/GroupContext";
import { cn } from "@/lib/utils";

// Conversations next to the open chat. Small screens show one at a time:
// the list on /messages and the chat on /chat or /group.
export const MessagesLayout = () => {
  const { pathname, state } = useLocation();
  const openGroupId = useOpenGroupId();
  const isChatOpen = pathname === "/chat" || pathname === "/group";

  return (
    <div className="flex min-h-0 flex-1">
      <div
        className={cn(
          "min-h-0 w-full flex-col bg-card lg:flex lg:w-[22rem] lg:shrink-0 lg:border-r",
          isChatOpen ? "hidden" : "flex",
        )}
      >
        <ConversationList
          activeUserId={pathname === "/chat" ? state?.chatUser?.id : undefined}
          activeGroupId={openGroupId}
        />
      </div>
      <div
        className={cn(
          "min-h-0 min-w-0 flex-1 flex-col lg:flex",
          isChatOpen ? "flex" : "hidden",
        )}
      >
        <Outlet />
      </div>
    </div>
  );
};

// Shown beside the list until a conversation is chosen
export const NoChatSelected = () => (
  <div className="flex flex-1 items-center justify-center bg-canvas">
    <EmptyState
      icon={MessageSquare}
      title="Select a conversation"
      description="Your messages will appear here."
    />
  </div>
);
