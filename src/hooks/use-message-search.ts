import { useEffect, useRef, useState } from "react";
import { useSocket } from "@/contexts/SocketContext";
import { useToast } from "@/components/ui/use-toast";
import type { Message } from "@/lib/messages";
import { isSearchable } from "@/lib/search";
import {
  searchMessages,
  type FoundMessage,
  type SearchPlace,
} from "@/services/search";

const TYPING_PAUSE = 300;

// Searches the messages for what the user types, everywhere or in one chat
export const useMessageSearch = (
  text: string,
  { partnerId, groupId }: SearchPlace = {},
) => {
  const query = isSearchable(text) ? text.trim() : "";
  const { socket, isConnected } = useSocket();
  const { toast } = useToast();
  // The results stay while the next ones are on their way
  const [results, setResults] = useState<FoundMessage[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [error, setError] = useState("");
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  // A new object searches again
  const [again, setAgain] = useState({ isRefresh: false });
  const lastAgainRef = useRef(again);
  const requestRef = useRef(new AbortController()); // Of the current words
  const isRefreshingRef = useRef(false);
  const shownRef = useRef({ status, count: 0 });
  shownRef.current = { status, count: results.length };

  // The same search again, without a change on the screen until it is done
  const refresh = () => {
    if (shownRef.current.status === "idle") return;
    setAgain({ isRefresh: shownRef.current.status === "ready" });
  };

  useEffect(() => {
    const controller = new AbortController();
    requestRef.current = controller;
    setIsLoadingMore(false);
    // Not if the words were changed
    const isRefresh = again !== lastAgainRef.current && again.isRefresh;
    lastAgainRef.current = again;
    isRefreshingRef.current = isRefresh;
    const count = isRefresh ? shownRef.current.count : 0;
    if (!isRefresh) setNext(null);
    if (!query) {
      setResults([]);
      setStatus("idle");
      return;
    }
    if (!isRefresh) setStatus("loading");
    const timeout = setTimeout(async () => {
      try {
        const found: FoundMessage[] = [];
        let after: string | null | undefined;
        do {
          const page = await searchMessages(
            query,
            { partnerId, groupId },
            after,
            controller.signal,
          );
          if (controller.signal.aborted) return;
          found.push(...page.results);
          after = page.next;
        } while (after && found.length < count); // As many as before
        setResults(found);
        setNext(after);
        setStatus("ready");
      } catch (failure) {
        if (controller.signal.aborted) return;
        setResults([]);
        setError((failure as Error).message);
        setStatus("error");
      }
      isRefreshingRef.current = false;
    }, TYPING_PAUSE);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [query, partnerId, groupId, again]);

  const loadMore = async () => {
    if (!next || isLoadingMore || isRefreshingRef.current) return;
    const { signal } = requestRef.current;
    setIsLoadingMore(true);
    try {
      const page = await searchMessages(
        query,
        { partnerId, groupId },
        next,
        signal,
      );
      if (signal.aborted) return;
      setResults((prev) => [...prev, ...page.results]);
      setNext(page.next);
    } catch (failure) {
      if (signal.aborted) return;
      toast({
        title: "Could not load more messages",
        description: (failure as Error).message,
        variant: "destructive",
      });
    }
    setIsLoadingMore(false);
  };

  // Messages may have been deleted while there was no connection
  useEffect(() => {
    if (isConnected) refresh();
  }, [isConnected]);

  // What was deleted or edited must not stay on the screen
  useEffect(() => {
    if (!socket) return;
    const remove = ({ messageId }: { messageId: string }) =>
      setResults((prev) => prev.filter(({ id }) => id !== messageId));
    const handleChanged = ({ id, type, content, isDeleted }: Message) => {
      if (isDeleted) remove({ messageId: id });
      else if (type === "text") {
        setResults((prev) =>
          prev.map((r) => (r.id === id ? { ...r, text: content } : r)),
        );
      }
    };
    socket.on("message-changed", handleChanged);
    socket.on("group-message-changed", handleChanged);
    socket.on("message-removed", remove);
    socket.on("group-message-removed", remove);
    // The user may have been removed, or someone's account deleted
    socket.on("groups-changed", refresh);
    socket.on("contacts-changed", refresh);
    return () => {
      socket.off("message-changed", handleChanged);
      socket.off("group-message-changed", handleChanged);
      socket.off("message-removed", remove);
      socket.off("group-message-removed", remove);
      socket.off("groups-changed", refresh);
      socket.off("contacts-changed", refresh);
    };
  }, [socket]);

  return {
    query, // Empty if there is too little to search for
    results,
    status,
    error,
    retry: () => setAgain({ isRefresh: false }),
    loadMore: next ? loadMore : undefined,
    isLoadingMore,
  };
};

export type MessageSearch = ReturnType<typeof useMessageSearch>;
