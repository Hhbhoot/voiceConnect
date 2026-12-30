import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Check, ImagePlus, Mic, SendHorizontal, X } from "lucide-react";
import EmojiPicker from "@/components/EmojiPicker";
import GifPicker from "@/components/GifPicker";
import IconButton from "@/components/IconButton";
import ImageUpload from "@/components/ImageUpload";
import MessageQuote from "@/components/MessageQuote";
import VoiceRecorder from "@/components/VoiceRecorder";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDuration } from "@/lib/format";
import { MAX_MESSAGE_LENGTH, type Quote } from "@/lib/messages";
import type { OutboxMessage } from "@/lib/outbox";
import { cn } from "@/lib/utils";
import { hasGifs, type Gif } from "@/services/gifs";

export type MessageDraft = Pick<OutboxMessage, "content" | "type"> &
  Partial<OutboxMessage>;

interface MessageComposerProps {
  label: string;
  value: string;
  onChange: (text: string) => void; // By the user
  onSubmit: () => void; // Only if something was written
  onSend: (message: MessageDraft) => void; // A photo, GIF or recording
  isEditing?: boolean;
  // Where the focus goes after the GIF window. The text box if not given.
  onCloseAutoFocus?: (event: Event) => void;
  // The message being answered or edited
  target?: { quote: Quote; title: string; onCancel: () => void } | null;
}

// Where a message is written. The ref is that of the text box.
const MessageComposer = forwardRef<HTMLTextAreaElement, MessageComposerProps>(
  (
    {
      label,
      value,
      onChange,
      onSubmit,
      onSend,
      isEditing = false,
      target,
      onCloseAutoFocus,
    },
    ref,
  ) => {
    const [showImageUpload, setShowImageUpload] = useState(false);
    const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);
    const [showGifs, setShowGifs] = useState(false);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => inputRef.current!);

    // Grow with the text, up to the limit set in the styles
    useLayoutEffect(() => {
      const input = inputRef.current;
      if (!input) return;
      input.style.height = "auto";
      input.style.height = `${input.scrollHeight}px`;
    }, [value]);

    const submit = (event: React.SyntheticEvent) => {
      event.preventDefault();
      if (!value.trim()) return;
      inputRef.current?.focus(); // The button may be gone
      onSubmit();
    };

    const handleKeyDown = (event: React.KeyboardEvent) => {
      // Enter also confirms a suggestion when typing e.g. Japanese
      if (
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.nativeEvent.isComposing
      ) {
        submit(event);
      } else if (event.key === "Escape" && target) {
        event.preventDefault();
        target.onCancel();
      }
    };

    const addEmoji = (emoji: string) => {
      onChange(value + emoji);
      inputRef.current?.focus();
    };

    const sendImage = (photo: File, caption?: string) =>
      onSend({
        content: caption || "Photo",
        type: "image",
        upload: photo,
        caption,
      });

    const sendGif = (gif: Gif) =>
      onSend({ content: "GIF", type: "gif", ...gif });

    const sendVoiceMessage = (recording: Blob, duration: number) => {
      onSend({
        content: `Voice message (${formatDuration(duration)})`,
        type: "voice",
        upload: recording,
        duration,
      });
      setShowVoiceRecorder(false);
    };

    return (
      <>
        <form
          onSubmit={submit}
          className="shrink-0 bg-canvas px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1 sm:px-4 sm:pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <div className="rounded-3xl border bg-card p-1 shadow-sm transition-shadow has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-1 has-[textarea:focus-visible]:ring-ring">
            {target && (
              <div className="mb-1 flex items-center gap-1 p-1 pl-2">
                <div className="min-w-0 flex-1">
                  <MessageQuote quote={target.quote} title={target.title} />
                </div>
                <IconButton
                  label={isEditing ? "Cancel editing" : "Cancel reply"}
                  onClick={() => {
                    target.onCancel();
                    inputRef.current?.focus();
                  }}
                  className="shrink-0 text-muted-foreground"
                >
                  <X />
                </IconButton>
              </div>
            )}
            {/* The text goes below the buttons if there is no room for it */}
            <div className="flex flex-wrap items-end">
              {!isEditing && (
                <IconButton
                  label="Send a photo"
                  onClick={() => setShowImageUpload(true)}
                  className="shrink-0 rounded-full text-muted-foreground"
                >
                  <ImagePlus />
                </IconButton>
              )}
              {!isEditing && hasGifs && (
                <IconButton
                  label="Send a GIF"
                  onClick={() => setShowGifs(true)}
                  className={cn(
                    "shrink-0 rounded-full text-xs font-bold text-muted-foreground",
                    // More room for the text on phones
                    value && "hidden sm:inline-flex",
                  )}
                >
                  GIF
                </IconButton>
              )}
              <EmojiPicker onEmojiSelect={addEmoji} />
              <div className="flex min-w-0 flex-1 basis-40 items-end">
                <Textarea
                  ref={inputRef}
                  rows={1}
                  value={value}
                  onChange={(event) => onChange(event.target.value)}
                  onKeyDown={handleKeyDown}
                  aria-label={label}
                  placeholder="Message"
                  maxLength={MAX_MESSAGE_LENGTH}
                  className="max-h-36 min-h-10 min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2.5 leading-5 focus-visible:ring-0 focus-visible:ring-offset-0"
                />
                {value.trim() || isEditing ? (
                  <Button
                    type="submit"
                    size="icon"
                    aria-label={isEditing ? "Save changes" : "Send"}
                    disabled={!value.trim()}
                    className="shrink-0 rounded-full"
                  >
                    {isEditing ? <Check /> : <SendHorizontal />}
                  </Button>
                ) : (
                  <IconButton
                    label="Record a voice message"
                    onClick={() => setShowVoiceRecorder(true)}
                    className="shrink-0 rounded-full text-muted-foreground"
                  >
                    <Mic />
                  </IconButton>
                )}
              </div>
            </div>
          </div>
        </form>

        <ImageUpload
          isOpen={showImageUpload}
          onClose={() => setShowImageUpload(false)}
          onImageSend={sendImage}
        />
        <GifPicker
          isOpen={showGifs}
          onClose={() => setShowGifs(false)}
          onSelect={sendGif}
          onCloseAutoFocus={
            onCloseAutoFocus ??
            ((event) => {
              event.preventDefault();
              inputRef.current?.focus();
            })
          }
        />
        <VoiceRecorder
          isOpen={showVoiceRecorder}
          onClose={() => setShowVoiceRecorder(false)}
          onVoiceSend={sendVoiceMessage}
        />
      </>
    );
  },
);
MessageComposer.displayName = "MessageComposer";

export default MessageComposer;
