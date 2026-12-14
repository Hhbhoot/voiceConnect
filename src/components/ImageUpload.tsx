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
import { ImagePlus, Loader2, X } from "lucide-react";
import { API_CONFIG } from "@/config/env";
import { useToast } from "@/components/ui/use-toast";
import { authFetch } from "@/services/auth";

interface ImageUploadProps {
  isOpen: boolean;
  onClose: () => void;
  onImageSend: (imageUrl: string, publicId: string, caption?: string) => void;
}

const ImageUpload: React.FC<ImageUploadProps> = ({
  isOpen,
  onClose,
  onImageSend,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const resetState = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setCaption("");
    setIsUploading(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // Also when the chat closes this window
  useEffect(() => {
    if (!isOpen) resetState();
  }, [isOpen]);

  const handleClose = () => {
    if (!isUploading) onClose();
  };

  const processFile = (file: File) => {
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

    setSelectedFile(file);

    // Create preview
    const reader = new FileReader();
    reader.onload = (e) => {
      setPreviewUrl(e.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) return;

    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append("image", selectedFile);
      const response = await authFetch(`${API_CONFIG.BASE_URL}/upload/image`, {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        throw new Error("Upload failed");
      }

      const result = await response.json();
      if (result.success) {
        // Send the image message
        onImageSend(
          result.imageUrl,
          result.publicId,
          caption.trim() || undefined,
        );

        onClose();
      } else {
        throw new Error(result.error || "Upload failed");
      }
    } catch (error) {
      console.error("Upload error:", error);
      toast({
        title: "Photo not sent",
        description: "It could not be uploaded. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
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
    <Dialog open={isOpen} onOpenChange={handleClose}>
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
                disabled={isUploading}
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
                disabled={isUploading}
              />
            </div>
            <DialogFooter className="gap-2 sm:space-x-0">
              <Button
                variant="outline"
                onClick={handleClose}
                disabled={isUploading}
              >
                Cancel
              </Button>
              <Button onClick={handleUpload} disabled={isUploading}>
                {isUploading && <Loader2 className="animate-spin" />}
                {isUploading ? "Sending..." : "Send"}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ImageUpload;
