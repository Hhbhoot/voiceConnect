import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useToast } from "@/components/ui/use-toast";
import type { Message } from "@/lib/messages";

const JUMP_PAGE_SIZE = 500; // The most the server sends at once

interface Options {
  messages: Message[]; // As the server has them
  isLoaded: boolean; // The newest ones are here
  hasOlder: boolean;
  isLoadingOlder: boolean;
  loadOlder: (limit: number) => Promise<boolean>; // False if it failed
  goToMessage: (messageId: string) => void;
}

// Goes to a message that may not be loaded yet, such as one that was searched
// for. Everything up to it is loaded, so that the chat has no gaps.
export const useJumpToMessage = ({
  messages,
  isLoaded,
  hasOlder,
  isLoadingOlder,
  loadOlder,
  goToMessage,
}: Options) => {
  const { key, state } = useLocation();
  const { toast } = useToast();
  const [messageId, setMessageId] = useState<string>();

  // Chosen on another page, or in the list next to the chat
  useEffect(() => {
    setMessageId(state?.messageId);
    // Not again after a reload or on the way back. The router has no way to
    // change its state without going to the page once more.
    const { history } = window;
    if (state?.messageId && history.state?.key === key) {
      const usr = { ...state, messageId: undefined };
      history.replaceState({ ...history.state, usr }, "");
    }
  }, [key]);

  useEffect(() => {
    if (!messageId) return;
    if (messages.some(({ id }) => id === messageId)) {
      goToMessage(messageId);
      setMessageId(undefined);
      return;
    }
    if (!isLoaded || isLoadingOlder) return;
    const stop = () =>
      setMessageId((prev) => (prev === messageId ? undefined : prev));
    if (!hasOlder) {
      toast({ title: "This message is no longer available" });
      stop();
      return;
    }
    loadOlder(JUMP_PAGE_SIZE).then((isDone) => !isDone && stop());
  }, [messageId, messages, isLoaded, hasOlder, isLoadingOlder]);

  return { jumpTo: setMessageId, isJumping: messageId !== undefined };
};
