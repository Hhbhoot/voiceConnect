import { useState } from "react";
import { Download, ImageOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { downloadFile } from "@/lib/download";
import { cn } from "@/lib/utils";

interface ChatImageProps {
  imageUrl: string;
  caption?: string;
  info: React.ReactNode; // Next to the text
  pictureInfo: React.ReactNode; // On the photo, if there is no text
}

const ChatImage = ({
  imageUrl,
  caption,
  info,
  pictureInfo,
}: ChatImageProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const { toast } = useToast();

  const download = () =>
    downloadFile(imageUrl, "photo").catch((error) => {
      console.error("Download error:", error);
      toast({
        title: "Download failed",
        description: "Please try again.",
        variant: "destructive",
      });
    });

  return (
    <>
      {status === "error" ? (
        <p className="flow-root px-3 py-2 text-sm">
          <ImageOff className="mr-2 inline h-4 w-4" aria-hidden />
          This photo can't be shown.
          {!caption && info}
        </p>
      ) : (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label={caption ? `Open photo: ${caption}` : "Open photo"}
          className={cn(
            "block w-64 max-w-full overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-72",
            status === "loading" && "h-48 animate-pulse bg-muted",
          )}
        >
          <img
            src={imageUrl}
            alt=""
            onLoad={() => setStatus("ready")}
            onError={() => setStatus("error")}
            className="max-h-96 w-full object-cover"
          />
        </button>
      )}
      {caption && (
        <p className="flow-root max-w-72 break-words px-2.5 pb-1 pt-1.5 text-[0.9375rem] leading-snug">
          {caption}
          {info}
        </p>
      )}
      {!caption && status !== "error" && pictureInfo}

      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-w-4xl gap-4 p-4">
          <DialogTitle className="text-base">Photo</DialogTitle>
          <DialogDescription className={cn(!caption && "sr-only")}>
            {caption || "Shared in this conversation"}
          </DialogDescription>
          <img
            src={imageUrl}
            alt={caption || "Shared photo"}
            className="max-h-[70dvh] w-full rounded-md object-contain"
          />
          <Button variant="outline" onClick={download} className="ml-auto">
            <Download />
            Download
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ChatImage;
