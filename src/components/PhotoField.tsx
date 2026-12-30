import { useRef } from "react";
import { Camera, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { describeError } from "@/lib/errors";
import { toSquareJpeg } from "@/lib/image";
import { cn } from "@/lib/utils";

interface PhotoFieldProps {
  name: string; // Such as "Profile photo"
  avatar: React.ReactNode;
  hasPhoto: boolean;
  isSaving: boolean;
  onSavingChange: (isSaving: boolean) => void;
  onSave: (photo: Blob) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
}

// The photo of a person or group, with buttons to change it. Saved right away.
const PhotoField = ({
  name,
  avatar,
  hasPhoto,
  isSaving,
  onSavingChange,
  onSave,
  onRemove,
}: PhotoFieldProps) => {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);

  const run = async (action: () => Promise<unknown>, result: string) => {
    onSavingChange(true);
    try {
      await action();
      toast({ title: `${name} ${result}` });
    } catch (error) {
      toast({
        title: `Photo not ${result}`,
        description: describeError(error),
        variant: "destructive",
      });
    } finally {
      onSavingChange(false);
    }
  };

  const change = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ""; // The same file can be chosen again
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast({
        title: "This is not a photo",
        description: "Choose a JPG, PNG or WebP file.",
        variant: "destructive",
      });
      return;
    }
    await run(async () => onSave(await toSquareJpeg(file)), "saved");
  };

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative">
        {avatar}
        {isSaving && (
          <span
            role="status"
            className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50"
          >
            <Loader2 className="h-6 w-6 animate-spin text-white" />
            <span className="sr-only">Saving photo</span>
          </span>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={change}
        />
        <Button
          ref={changeRef}
          type="button"
          variant="outline"
          className={cn(isSaving && "opacity-50")}
          onClick={() => !isSaving && fileRef.current?.click()}
          aria-disabled={isSaving}
        >
          <Camera />
          {hasPhoto ? "Change photo" : "Add photo"}
        </Button>
        {hasPhoto && (
          <Button
            type="button"
            variant="ghost"
            className={cn(isSaving && "opacity-50")}
            onClick={() => {
              if (isSaving) return;
              changeRef.current?.focus(); // This button disappears
              run(onRemove, "removed");
            }}
            aria-disabled={isSaving}
          >
            Remove
          </Button>
        )}
      </div>
    </div>
  );
};

export default PhotoField;
