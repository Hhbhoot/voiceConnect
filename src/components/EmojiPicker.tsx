import { useState } from "react";
import { Smile } from "lucide-react";
import EmojiGrid from "@/components/EmojiGrid";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface EmojiPickerProps {
  onEmojiSelect: (emoji: string) => void;
}

const EmojiPicker = ({ onEmojiSelect }: EmojiPickerProps) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Add emoji"
          className="shrink-0 rounded-full text-muted-foreground"
        >
          <Smile />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-2" side="top" align="end">
        <EmojiGrid
          onSelect={(emoji) => {
            onEmojiSelect(emoji);
            setIsOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
};

export default EmojiPicker;
