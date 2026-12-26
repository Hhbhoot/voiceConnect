import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { findGifs, type Gif, type GifResult } from "@/services/gifs";

const TYPING_PAUSE = 400;

interface GifPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (gif: Gif) => void;
  onCloseAutoFocus: (event: Event) => void;
}

const GifSearch = ({ onSelect }: { onSelect: (gif: Gif) => void }) => {
  const [text, setText] = useState("");
  const [search, setSearch] = useState({ query: "", page: 1 });
  const [gifs, setGifs] = useState<GifResult[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const query = text.trim();
    if (query === search.query) return;
    const timeout = setTimeout(
      () => setSearch({ query, page: 1 }),
      TYPING_PAUSE,
    );
    return () => clearTimeout(timeout);
  }, [text, search.query]);

  // A new object starts the same search again
  useEffect(() => {
    const controller = new AbortController();
    const { query, page } = search;
    if (page === 1) {
      setGifs([]);
      setHasMore(false);
      listRef.current?.scrollTo(0, 0);
    }
    setStatus("loading");
    findGifs(query, page, controller.signal)
      .then((found) => {
        if (controller.signal.aborted) return;
        setGifs((prev) => {
          const known = new Set(prev.map((gif) => gif.id));
          return [...prev, ...found.gifs.filter((gif) => !known.has(gif.id))];
        });
        setHasMore(found.hasMore);
        setStatus("ready");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.error("Error loading GIFs:", error);
        setStatus("error");
      });
    return () => controller.abort();
  }, [search]);

  // Two columns, each next GIF goes where there is more room
  const columns: { height: number; gifs: GifResult[] }[] = [
    { height: 0, gifs: [] },
    { height: 0, gifs: [] },
  ];
  for (const gif of gifs) {
    const [left, right] = columns;
    const column = right.height < left.height ? right : left;
    column.gifs.push(gif);
    column.height += gif.preview.height / gif.preview.width;
  }

  return (
    <>
      <Input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Search KLIPY"
        placeholder="Search KLIPY" // Required by the GIF service
        maxLength={50}
      />
      <div
        ref={listRef}
        className="h-[min(24rem,45dvh)] overflow-y-auto rounded-md"
      >
        <div className="flex gap-2">
          {columns.map((column, i) => (
            <div key={i} className="flex min-w-0 flex-1 flex-col gap-2">
              {column.gifs.map(({ id, title, preview, gif }) => (
                <button
                  key={id}
                  type="button"
                  aria-label={`Send GIF: ${title}`}
                  onClick={() => onSelect(gif)}
                  className="overflow-hidden rounded-md bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <img
                    src={preview.gifUrl}
                    alt=""
                    loading="lazy"
                    style={{
                      aspectRatio: `${preview.width} / ${preview.height}`,
                    }}
                    className="w-full"
                  />
                </button>
              ))}
            </div>
          ))}
        </div>
        <div
          role="status"
          className="flex flex-col items-center gap-3 py-6 text-sm text-muted-foreground"
        >
          {status === "loading" && "Loading GIFs..."}
          {status === "ready" && gifs.length === 0 && "No GIFs found"}
          {status === "error" && (
            <>
              GIFs could not be loaded.
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSearch({ ...search })}
              >
                Try again
              </Button>
            </>
          )}
          {status === "ready" && hasMore && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSearch({ ...search, page: search.page + 1 })}
            >
              Show more
            </Button>
          )}
        </div>
      </div>
      <p className="text-center text-xs text-muted-foreground">
        Powered by KLIPY
      </p>
    </>
  );
};

const GifPicker = ({
  isOpen,
  onClose,
  onSelect,
  onCloseAutoFocus,
}: GifPickerProps) => (
  <Dialog open={isOpen} onOpenChange={onClose}>
    <DialogContent
      className="p-4 sm:max-w-md"
      onCloseAutoFocus={onCloseAutoFocus}
      onOpenAutoFocus={(event) => {
        // On phones the keyboard would cover the GIFs
        if (!window.matchMedia("(pointer: coarse)").matches) return;
        event.preventDefault();
        (event.currentTarget as HTMLElement).focus();
      }}
    >
      <DialogHeader>
        <DialogTitle>Send a GIF</DialogTitle>
        <DialogDescription className="sr-only">
          Search for a GIF, and choose one to send it
        </DialogDescription>
      </DialogHeader>
      <GifSearch
        onSelect={(gif) => {
          onSelect(gif);
          onClose();
        }}
      />
    </DialogContent>
  </Dialog>
);

export default GifPicker;
