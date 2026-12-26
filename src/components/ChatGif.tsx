import { useState } from "react";
import { ImageOff } from "lucide-react";

interface ChatGifProps {
  url: string;
  width?: number;
  height?: number;
}

const ChatGif = ({ url, width = 1, height = 1 }: ChatGifProps) => {
  const [hasFailed, setHasFailed] = useState(false);

  if (hasFailed) {
    return (
      <p className="flex items-center gap-2 px-3 py-2 text-sm">
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden />
        This GIF can't be shown.
      </p>
    );
  }
  return (
    <img
      src={url}
      alt="GIF"
      onError={() => setHasFailed(true)}
      // Takes its space before it is loaded, so that the chat does not jump
      style={{ aspectRatio: `${width} / ${height}` }}
      className="max-h-80 w-64 max-w-full rounded-xl bg-muted object-contain"
    />
  );
};

export default ChatGif;
