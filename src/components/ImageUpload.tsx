import { useEffect, useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { ImagePlus, X } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";

interface ImageUploadProps {
  isOpen: boolean;
  onClose: () => void;
  onImageSend: (photo: File, caption?: string) => void;
}

const ImageUpload: React.FC<ImageUploadProps> = ({
  isOpen,
  onClose,
  onImageSend,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef(0); // Increased when another photo is chosen or none
  const { toast } = useToast();

  const resetState = () => {
    pickRef.current += 1;
    setSelectedFile(null);
    setPreviewUrl(null);
    setCaption("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  useEffect(() => {
    if (previewUrl) return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  // Also when the chat closes this window
  useEffect(() => {
    if (!isOpen) resetState();
  }, [isOpen]);

  const processFile = async (file: File) => {
    const pick = ++pickRef.current;
    // Validate file type
    if (!file.type.startsWith("image/")) {
      toast({
        title: "This is not a photo",
        description: "Choose a JPG, PNG, GIF or WebP file.",
        variant: "destructive",
      });
      return;
    }

    // Validate file size (5MB limit)
    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: "This photo is too large",
        description: "Choose one smaller than 5 MB.",
        variant: "destructive",
      });
      return;
    }

    // Sending may have to wait. Keep a copy, as the file may be changed or
    // deleted until then.
    try {
      const copy = new File([await file.arrayBuffer()], file.name, {
        type: file.type,
      });
      if (pick !== pickRef.current) return;
      setSelectedFile(copy);
      setPreviewUrl(URL.createObjectURL(copy));
    } catch (error) {
      console.error("Error reading photo:", error);
      toast({
        title: "This photo could not be opened",
        description: "Please choose it again.",
        variant: "destructive",
      });
    }
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleSend = () => {
    if (!selectedFile) return;
    onImageSend(selectedFile, caption.trim() || undefined);
    onClose();
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const files = Array.from(e.dataTransfer.files);
    const imageFile = files.find((file) => file.type.startsWith("image/"));

    if (imageFile) {
      processFile(imageFile);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send a photo</DialogTitle>
          <DialogDescription>
            JPG, PNG, GIF or WebP, up to 5 MB.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileSelect}
          className="hidden"
        />

        {!selectedFile ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            className="flex w-full flex-col items-center rounded-lg border border-dashed border-input px-6 py-12 text-center transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ImagePlus
              className="mb-3 h-7 w-7 text-muted-foreground"
              aria-hidden
            />
            <span className="font-medium">Choose a photo</span>
            <span className="mt-1 text-sm text-muted-foreground">
              or drop it here
            </span>
          </button>
        ) : (
          <div className="space-y-4">
            <div className="relative">
              <img
                src={previewUrl || ""}
                alt="Selected photo"
                className="max-h-64 w-full rounded-lg bg-muted object-contain"
              />
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label="Remove photo"
                className="absolute right-2 top-2 h-8 w-8 rounded-full"
                onClick={resetState}
              >
                <X />
              </Button>
            </div>
            <div className="space-y-2">
              <Label htmlFor="caption">Caption (optional)</Label>
              <Textarea
                id="caption"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                className="resize-none"
                rows={2}
                maxLength={500}
              />
            </div>
            <DialogFooter className="gap-2 sm:space-x-0">
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={handleSend}>Send</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ImageUpload;
