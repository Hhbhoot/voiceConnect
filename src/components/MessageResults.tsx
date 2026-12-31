import { useLayoutEffect, useRef } from "react";
import { Image as ImageIcon, RotateCw, Search } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import ListSkeleton from "@/components/ListSkeleton";
import { Button } from "@/components/ui/button";
import type { MessageSearch } from "@/hooks/use-message-search";
import { formatShort } from "@/lib/format";
import { findParts, toWords } from "@/lib/search";
import type { FoundMessage } from "@/services/search";

interface Description {
  title: string;
  avatar?: React.ReactNode;
  author?: string; // Before the text
}

interface MessageResultsProps {
  search: MessageSearch;
  describe: (message: FoundMessage) => Description;
  onChoose: (message: FoundMessage) => void;
}

// For screen readers. Must be there before the results are.
export const SearchStatus = ({ search }: { search: MessageSearch }) => {
  const { status, results, loadMore } = search;
  const count = results.length;
  return (
    <p role="status" className="sr-only">
      {status === "ready" &&
        (count === 0
          ? "No messages found"
          : loadMore
            ? `The newest ${count} messages found`
            : `${count} ${count === 1 ? "message" : "messages"} found`)}
    </p>
  );
};

// The messages that were found, with the words marked
const MessageResults = ({
  search,
  describe,
  onChoose,
}: MessageResultsProps) => {
  const { query, results, status, error, retry, loadMore, isLoadingMore } =
    search;
  const words = toWords(query);
  const listRef = useRef<HTMLUListElement>(null);
  const shownBeforeRef = useRef<number | null>(null); // Asking for more

  // The button that was pressed is gone after the last page
  useLayoutEffect(() => {
    const index = shownBeforeRef.current;
    if (index === null || results.length <= index) return;
    shownBeforeRef.current = null;
    if (!loadMore && document.activeElement === document.body) {
      listRef.current?.children[index].querySelector("button")?.focus();
    }
  }, [results]);

  if (status === "error") {
    return (
      <EmptyState
        icon={Search}
        title="Messages could not be searched"
        description={error}
      >
        <Button variant="outline" onClick={retry}>
          <RotateCw />
          Try again
        </Button>
      </EmptyState>
    );
  }
  if (status === "loading" && results.length === 0) return <ListSkeleton />;

  return (
    <>
      <ul ref={listRef} className="space-y-0.5">
        {results.map((message) => {
          const { title, avatar, author } = describe(message);
          return (
            <li key={message.id}>
              <button
                type="button"
                onClick={() => onChoose(message)}
                className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                {avatar}
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-x-2 tight:flex-wrap">
                    <span className="min-w-0 truncate font-semibold">
                      {title}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatShort(message.timestamp)}
                    </span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {author && `${author}: `}
                    {message.type === "image" && (
                      <>
                        <ImageIcon
                          className="mr-1 inline h-3.5 w-3.5 align-[-0.15em]"
                          aria-hidden
                        />
                        <span className="sr-only">Photo: </span>
                      </>
                    )}
                    {findParts(message.text, words).map((part, index) =>
                      part.isMatch ? (
                        <mark
                          key={index}
                          className="rounded-sm bg-primary/15 font-semibold text-foreground"
                        >
                          {part.text}
                        </mark>
                      ) : (
                        part.text
                      ),
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {loadMore && (
        <div className="flex justify-center py-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              shownBeforeRef.current = results.length;
              loadMore();
            }}
            aria-disabled={isLoadingMore}
          >
            {isLoadingMore ? "Loading..." : "Show more"}
          </Button>
        </div>
      )}
    </>
  );
};

export default MessageResults;
