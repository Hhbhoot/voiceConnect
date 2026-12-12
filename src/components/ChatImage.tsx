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
}

const ChatImage = ({ imageUrl, caption }: ChatImageProps) => {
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
        <p className="flex items-center gap-2 px-3 py-2 text-sm">
          <ImageOff className="h-4 w-4 shrink-0" aria-hidden />
          This photo can't be shown.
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
        <p className="max-w-72 break-words px-3 py-2 text-sm">{caption}</p>
      )}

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
