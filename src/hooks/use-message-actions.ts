import { useEffect, useRef, useState, type RefObject } from "react";
import { useToast } from "@/components/ui/use-toast";
import {
  dropFailedEdit,
  getDraftReply,
  getFailedEdit,
  getUnsavedEdit,
  keepFailedEdit,
  onFailedEdit,
  setDraftReply,
  startSavingEdit,
  updateFailedEdit,
} from "@/lib/drafts";
import {
  sumUpReactions,
  toQuote,
  type Message,
  type Quote,
} from "@/lib/messages";
import type { MessageService } from "@/services/messages";

interface Target {
  action: "reply" | "edit";
  message: Message; // As it was then. It may not be loaded any more.
}

// The reply that was started in this chat before
const findReply = (chatId?: string): Target | null => {
  const message = chatId && getDraftReply(chatId);
  return message ? { action: "reply", message } : null;
};

interface Options {
  chatId?: string; // The person or group
  ownId?: string;
  messages: Message[]; // As the server has them
  canWrite: boolean;
  text: string; // In the text box
  setText: (text: string) => void;
  inputRef: RefObject<HTMLTextAreaElement>;
  service: Pick<MessageService, "edit" | "react">;
  onChanged: (message: Message) => void; // Call `noteChanged` there too
}

// What can be done with the messages of a chat: reply, edit, react and go to
// the message a reply is about
export const useMessageActions = ({
  chatId,
  ownId,
  messages,
  canWrite,
  text,
  setText,
  inputRef,
  service,
  onChanged,
}: Options) => {
  const { toast } = useToast();
  // The message being answered or edited
  const [target, setTarget] = useState<Target | null>(() => findReply(chatId));
  const targetMessage =
    messages.find((m) => m.id === target?.message.id) ?? target?.message;
  const isEditing = target?.action === "edit";
  // What the user was writing before editing started
  const draftRef = useRef<{ text: string; reply: Target | null }>({
    text: "",
    reply: null,
  });
  // A failed edit waits until a reply that was started after it is sent
  const isReplyFirstRef = useRef(false);
  // Kept with the draft when another chat is opened
  useEffect(() => {
    const reply = isEditing ? draftRef.current.reply : target;
    if (chatId) setDraftReply(chatId, reply?.message);
  }, [target]);
  const [highlightedId, setHighlightedId] = useState<string>();
  // The user's own reactions the server has not confirmed yet, by message
  const [savingReactions, setSavingReactions] = useState<
    Record<string, string | null>
  >({});

  // Shown right away, and corrected if the server refuses it
  const react = async (message: Message, emoji: string | null) => {
    if (message.id in savingReactions) return;
    setSavingReactions((prev) => ({ ...prev, [message.id]: emoji }));
    try {
      onChanged(await service.react(message.id, emoji));
    } catch (error) {
      toast({
        title: "Reaction not saved",
        description: (error as Error).message,
        variant: "destructive",
      });
    } finally {
      setSavingReactions(({ [message.id]: _, ...others }) => others);
    }
  };

  const reactionsOf = ({ id, reactions }: Message) =>
    sumUpReactions(reactions, ownId, savingReactions[id]);

  // Back to writing a new message
  const leaveTarget = () => {
    if (isEditing) {
      setText(draftRef.current.text);
      // Kept if it can be changed again later, such as after unblocking
      if (canWrite) dropFailedEdit(target.message.id);
    }
    setTarget(isEditing ? draftRef.current.reply : null);
  };

  const startReply = (message: Message) => {
    if (isEditing) setText(draftRef.current.text);
    isReplyFirstRef.current = true;
    setTarget({ action: "reply", message });
    inputRef.current?.focus();
  };

  const startEdit = (message: Message) => {
    if (!isEditing) Object.assign(draftRef.current, { text, reply: target });
    setTarget({ action: "edit", message });
    setText(getUnsavedEdit(message.id) ?? message.content);
    inputRef.current?.focus();
  };

  // It was deleted in the meantime, or writing is no longer possible
  const isTargetGone =
    targetMessage?.isDeleted || (target !== null && !canWrite);
  useEffect(() => {
    if (isTargetGone) leaveTarget();
  }, [isTargetGone, target]);

  // Goes on with changes that could not be saved, one message at a time. What is
  // in the box now becomes the draft.
  const resumeEdit = () => {
    if (!chatId || !canWrite || isEditing || isReplyFirstRef.current) {
      return false;
    }
    const edit = getFailedEdit(chatId);
    if (!edit) return false;
    Object.assign(draftRef.current, { text, reply: target });
    setTarget({ action: "edit", message: edit.message });
    setText(edit.content);
    return true;
  };
  useEffect(() => {
    if (target?.action !== "reply") isReplyFirstRef.current = false;
    resumeEdit();
  }, [target, canWrite]);
  const resumeRef = useRef(resumeEdit);
  resumeRef.current = resumeEdit;
  useEffect(
    () =>
      onFailedEdit(() => {
        if (resumeRef.current()) inputRef.current?.focus();
      }),
    [],
  );
  useEffect(() => {
    if (isEditing) updateFailedEdit(target.message.id, text);
  }, [text]);

  // For another chat, with what was written there before
  const open = (draft: string) => {
    isReplyFirstRef.current = false;
    const reply = findReply(chatId);
    const edit = chatId && canWrite && getFailedEdit(chatId);
    if (edit) draftRef.current = { text: draft, reply };
    setTarget(edit ? { action: "edit", message: edit.message } : reply);
    setText(edit ? edit.content : draft);
  };

  // The user can go on writing meanwhile, and even change the message again
  const editedRef = useRef<{ id?: string; text: string }>();
  editedRef.current = { id: isEditing ? target.message.id : undefined, text };
  const saveEdit = async (content: string) => {
    const message = targetMessage!;
    leaveTarget();
    const endSaving = startSavingEdit(message.id, content);
    try {
      onChanged(await service.edit(message.id, content));
      endSaving();
    } catch (error) {
      // A newer change replaced it, or this user signed out
      if (!endSaving() || !chatId) return;
      const reason = (error as Error).message.replace(/[^.!?]$/, "$&.");
      toast({
        title: "Message could not be changed",
        description: `${reason} Your text is kept in the chat.`,
        variant: "destructive",
      });
      const edited = editedRef.current;
      const isEditedAgain = edited?.id === message.id;
      keepFailedEdit({
        chatId,
        message,
        content: isEditedAgain ? edited.text : content,
      });
    }
  };

  const goToMessage = (messageId: string) => {
    const row = document.getElementById(`message-${messageId}`);
    row?.scrollIntoView({ block: "center" });
    row?.focus({ preventScroll: true });
    setHighlightedId(messageId);
  };
  useEffect(() => {
    if (!highlightedId) return;
    const timeout = setTimeout(() => setHighlightedId(undefined), 1500);
    return () => clearTimeout(timeout);
  }, [highlightedId]);

  // Someone edited or deleted a message
  const noteChanged = (message: Message) =>
    setTarget((prev) =>
      prev?.message.id === message.id ? { ...prev, message } : prev,
    );

  // The user deleted a message for themselves
  const noteRemoved = (messageId: string) =>
    setTarget((prev) =>
      prev?.message.id === messageId
        ? { ...prev, message: { ...prev.message, isDeleted: true } }
        : prev,
    );

  // The quote for a new message, which ends replying
  const takeReply = (): Quote | undefined => {
    if (target?.action !== "reply" || !targetMessage) return undefined;
    setTarget(null);
    return toQuote(targetMessage);
  };

  // Replies that are not sent yet do not hear of changes to the original
  const currentQuote = (quote: Quote): Quote => {
    const original = messages.find((m) => m.id === quote.id);
    if (!original) return quote;
    return original.isDeleted
      ? { id: quote.id, isDeleted: true }
      : toQuote(original);
  };

  return {
    target: target && targetMessage ? targetMessage : undefined,
    isEditing,
    highlightedId,
    react,
    reactionsOf,
    startReply,
    startEdit,
    saveEdit,
    leaveTarget,
    takeReply,
    goToMessage,
    currentQuote,
    noteChanged,
    noteRemoved,
    open,
    // What to keep as the draft of this chat: not a message that is edited
    getDraftText: () => (isEditing ? draftRef.current.text : text),
  };
};
