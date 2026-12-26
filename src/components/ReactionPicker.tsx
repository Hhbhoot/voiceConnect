import EmojiGrid from "@/components/EmojiGrid";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ReactionPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (emoji: string) => void;
  onCloseAutoFocus: (event: Event) => void;
}

const ReactionPicker = ({
  isOpen,
  onClose,
  onSelect,
  onCloseAutoFocus,
}: ReactionPickerProps) => (
  <Dialog open={isOpen} onOpenChange={onClose}>
    <DialogContent className="max-w-sm p-4" onCloseAutoFocus={onCloseAutoFocus}>
      <DialogHeader>
        <DialogTitle>React</DialogTitle>
        <DialogDescription className="sr-only">
          Choose an emoji for this message
        </DialogDescription>
      </DialogHeader>
      <EmojiGrid
        onSelect={(emoji) => {
          onSelect(emoji);
          onClose();
        }}
      />
    </DialogContent>
  </Dialog>
);

export default ReactionPicker;
