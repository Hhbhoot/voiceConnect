import { useState } from "react";
import { ImageOff } from "lucide-react";

interface ChatGifProps {
  url: string;
  width?: number;
  height?: number;
  info: React.ReactNode; // Next to the text, if the GIF can't be shown
  pictureInfo: React.ReactNode; // On the GIF
}

const ChatGif = ({
  url,
  width = 1,
  height = 1,
  info,
  pictureInfo,
}: ChatGifProps) => {
  const [hasFailed, setHasFailed] = useState(false);

  if (hasFailed) {
    return (
      <p className="flow-root px-3 py-2 text-sm">
        <ImageOff className="mr-2 inline h-4 w-4" aria-hidden />
        This GIF can't be shown.
        {info}
      </p>
    );
  }
  return (
    <>
      <img
        src={url}
        alt="GIF"
        onError={() => setHasFailed(true)}
        // Takes its space before it is loaded, so that the chat does not jump
        style={{ aspectRatio: `${width} / ${height}` }}
        className="max-h-80 w-64 max-w-full rounded-xl bg-muted object-contain"
      />
      {pictureInfo}
    </>
  );
};

export default ChatGif;
