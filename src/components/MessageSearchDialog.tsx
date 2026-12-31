import { useRef, useState } from "react";
import MessageResults, { SearchStatus } from "@/components/MessageResults";
import SearchInput from "@/components/SearchInput";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMessageSearch } from "@/hooks/use-message-search";
import { MAX_QUERY_LENGTH } from "@/lib/search";
import type { FoundMessage, SearchPlace } from "@/services/search";

interface ChatSearchProps {
  place: SearchPlace;
  nameOf: (message: FoundMessage) => string; // Who wrote it
  onChoose: (messageId: string) => void;
}

// Separate, so that it starts empty every time
const ChatSearch = ({ place, nameOf, onChoose }: ChatSearchProps) => {
  const [text, setText] = useState("");
  const search = useMessageSearch(text, place);
  const isEmpty = search.status === "ready" && search.results.length === 0;
  return (
    <>
      <SearchInput
        label="Search messages"
        value={text}
        maxLength={MAX_QUERY_LENGTH}
        onChange={setText}
      />
      <div className="-mx-2 h-[min(24rem,55dvh)] overflow-y-auto">
        <MessageResults
          search={search}
          describe={(message) => ({ title: nameOf(message) })}
          onChoose={({ id }) => onChoose(id)}
        />
        {(isEmpty || search.status === "idle") && (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            {isEmpty
              ? "No messages found"
              : "Find messages and photo captions by their words."}
          </p>
        )}
        <SearchStatus search={search} />
      </div>
    </>
  );
};

interface MessageSearchDialogProps extends ChatSearchProps {
  chatName: string;
  isOpen: boolean;
  onClose: () => void;
  onFocusBack: () => void; // Closed without choosing a message
}

// Searches one chat
const MessageSearchDialog = ({
  chatName,
  isOpen,
  onClose,
  onChoose,
  onFocusBack,
  ...props
}: MessageSearchDialogProps) => {
  // Shown once the window is gone, as it holds the focus
  const chosenRef = useRef<string | null>(null);
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="p-4 sm:max-w-md sm:p-6"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (chosenRef.current) onChoose(chosenRef.current);
          else onFocusBack();
          chosenRef.current = null;
        }}
      >
        <DialogHeader>
          <DialogTitle className="px-6 leading-snug sm:pl-0">
            Search messages
          </DialogTitle>
          <DialogDescription className="truncate">
            In your chat with {chatName}
          </DialogDescription>
        </DialogHeader>
        <ChatSearch
          {...props}
          onChoose={(messageId) => {
            chosenRef.current = messageId;
            onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
};

export default MessageSearchDialog;
