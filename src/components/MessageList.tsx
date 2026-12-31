import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ArrowDown, MessageSquare } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import type { Message } from "@/lib/messages";

export interface MessageListHandle {
  // Call it before adding older messages above
  keepPosition: () => void;
}

interface MessageListProps {
  messages: Message[]; // Those not sent yet come last
  lastSaved?: Message; // The newest one the server has
  ownId?: string;
  isLoading: boolean;
  onRetry?: () => void; // Given if they could not be loaded
  hasOlder: boolean;
  isLoadingOlder: boolean;
  onLoadOlder: () => void;
  isJumping: boolean; // To a message that is not loaded yet
  highlightedId?: string; // The message the user went to
  emptyText?: string;
  renderMessage: (message: Message, index: number) => React.ReactNode;
}

// The messages of a chat. Stays at the newest one, unless the user is reading
// older ones.
const MessageList = forwardRef<MessageListHandle, MessageListProps>(
  (
    {
      messages,
      lastSaved,
      ownId,
      isLoading,
      onRetry,
      hasOlder,
      isLoadingOlder,
      onLoadOlder,
      isJumping,
      highlightedId,
      emptyText,
      renderMessage,
    },
    ref,
  ) => {
    const [hasUnseen, setHasUnseen] = useState(false);
    const viewportRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const isNearBottomRef = useRef(true);
    const lastShownRef = useRef<{ id?: string; saved?: Message }>({});
    const keepDistanceFromBottomRef = useRef<number | null>(null);
    const listElementRef = useRef<HTMLUListElement>(null);
    // The message that stays in place when something above it, such as a photo,
    // gets another height
    const anchorRef = useRef<{
      element: Element;
      top: number;
      scrollTop: number;
    }>();

    const topOf = (element: Element) =>
      element.getBoundingClientRect().top -
      viewportRef.current!.getBoundingClientRect().top;

    const setAnchor = (element?: Element | null) => {
      anchorRef.current = element
        ? {
            element,
            top: topOf(element),
            scrollTop: viewportRef.current!.scrollTop,
          }
        : undefined;
    };

    // The one in the middle of what is shown
    const findMiddle = () => {
      const rows = listElementRef.current?.children;
      if (!rows) return undefined;
      const middle = viewportRef.current!.clientHeight / 2;
      let start = 0;
      let end = rows.length - 1;
      while (start < end) {
        const index = Math.ceil((start + end) / 2);
        if (topOf(rows[index]) <= middle) start = index;
        else end = index - 1;
      }
      return rows[start];
    };

    useImperativeHandle(ref, () => ({
      keepPosition: () => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        keepDistanceFromBottomRef.current =
          viewport.scrollHeight - viewport.scrollTop;
      },
    }));

    const scrollToBottom = () => {
      const viewport = viewportRef.current;
      if (viewport) viewport.scrollTop = viewport.scrollHeight;
      isNearBottomRef.current = true;
      setHasUnseen(false);
    };

    useLayoutEffect(() => {
      if (isLoading) return;

      // Older messages were added above: keep what the user is reading in place
      const viewport = viewportRef.current;
      const distance = keepDistanceFromBottomRef.current;
      if (viewport && distance !== null) {
        viewport.scrollTop = viewport.scrollHeight - distance;
        keepDistanceFromBottomRef.current = null;
        return;
      }

      // The newest saved message may be above some that are not sent yet
      const last = messages[messages.length - 1];
      const before = lastShownRef.current;
      lastShownRef.current = { id: last?.id, saved: lastSaved };
      const isNew = !!last && last.id !== before.id;
      if (!isNew && lastSaved?.id === before.saved?.id) return;

      // Do not pull the user away from older messages they are reading
      if (isNearBottomRef.current || (isNew && last.delivery === "sending")) {
        scrollToBottom();
      } else if (
        lastSaved &&
        lastSaved.senderId !== ownId &&
        lastSaved.id !== before.saved?.id &&
        // Not if the last one was deleted
        lastSaved.timestamp >= (before.saved?.timestamp ?? "")
      ) {
        setHasUnseen(true);
      }
    }, [messages, isLoading]);

    // It stays where it is, also near the bottom, until the user scrolls
    useLayoutEffect(() => {
      if (!highlightedId) return;
      isNearBottomRef.current = false;
      setAnchor(document.getElementById(`message-${highlightedId}`));
    }, [highlightedId]);

    // Stay at the bottom, or at the message being read, when a photo loads, a
    // message is edited, or the box to write in grows
    useEffect(() => {
      const viewport = viewportRef.current;
      if (!viewport || !contentRef.current) return;
      const observer = new ResizeObserver(() => {
        const anchor = anchorRef.current;
        if (isNearBottomRef.current) {
          viewport.scrollTop = viewport.scrollHeight;
        } else if (anchor?.element.isConnected) {
          viewport.scrollTop += topOf(anchor.element) - anchor.top;
          anchor.scrollTop = viewport.scrollTop;
        }
      });
      observer.observe(viewport);
      observer.observe(contentRef.current);
      return () => observer.disconnect();
    }, []);

    const handleScroll = (event: React.UIEvent<HTMLElement>) => {
      const viewport = event.currentTarget;
      if (viewport.scrollTop < 100 && hasOlder) onLoadOlder();
      // Not scrolled by the user, but to keep a message in place
      if (viewport.scrollTop === anchorRef.current?.scrollTop) return;
      setAnchor(findMiddle());
      const distance =
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      isNearBottomRef.current = distance < 100;
      if (isNearBottomRef.current) setHasUnseen(false);
    };

    return (
      <div className="relative min-h-0 flex-1 bg-canvas">
        <div
          ref={viewportRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto px-4 pb-4 [overflow-anchor:none]"
        >
          <div ref={contentRef}>
            {isLoading && messages.length === 0 ? (
              <p
                role="status"
                className="py-16 text-center text-sm text-muted-foreground"
              >
                Loading messages...
              </p>
            ) : messages.length === 0 && onRetry ? (
              <EmptyState
                icon={MessageSquare}
                title="Messages could not be loaded"
                description="Check your connection and try again."
              >
                <Button variant="outline" onClick={onRetry}>
                  Try again
                </Button>
              </EmptyState>
            ) : messages.length === 0 ? (
              <EmptyState
                icon={MessageSquare}
                title="No messages yet"
                description={emptyText}
              />
            ) : (
              <>
                {hasOlder && (
                  <div className="flex justify-center pt-4">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={onLoadOlder}
                      disabled={isLoadingOlder}
                    >
                      {isLoadingOlder ? "Loading..." : "Load older messages"}
                    </Button>
                  </div>
                )}
                <ul ref={listElementRef}>{messages.map(renderMessage)}</ul>
              </>
            )}
          </div>
        </div>
        {isJumping && !isLoading && (
          <p
            role="status"
            className="absolute left-1/2 top-4 -translate-x-1/2 whitespace-nowrap rounded-full bg-card px-4 py-1.5 text-sm text-muted-foreground shadow-lg"
          >
            Opening message...
          </p>
        )}
        {hasUnseen && (
          <Button
            size="sm"
            onClick={scrollToBottom}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full shadow-lg"
          >
            <ArrowDown />
            New messages
          </Button>
        )}
      </div>
    );
  },
);
MessageList.displayName = "MessageList";

export default MessageList;
