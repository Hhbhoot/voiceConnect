import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import type { Message } from "@/lib/messages";
import type { MessageService } from "@/services/messages";

interface DeleteMessageDialogProps {
  message: Message | null; // The dialog is open while there is one
  isOwn: boolean;
  partnerName?: string; // Not in groups
  service: MessageService;
  onClose: () => void;
  onDeletedForEveryone: (message: Message) => void;
  onDeletedForMe: (messageId: string) => void;
  onCloseAutoFocus: (event: Event) => void;
}

const DeleteMessageDialog = ({
  message,
  isOwn,
  partnerName,
  service,
  onClose,
  onDeletedForEveryone,
  onDeletedForMe,
  onCloseAutoFocus,
}: DeleteMessageDialogProps) => {
  const { toast } = useToast();
  const [isDeleting, setIsDeleting] = useState(false);
  // Stays while the dialog fades out
  const [canDeleteForEveryone, setCanDeleteForEveryone] = useState(false);
  useEffect(() => {
    if (message) setCanDeleteForEveryone(isOwn && !message.isDeleted);
  }, [message, isOwn]);

  const run = async (action: () => Promise<void>) => {
    setIsDeleting(true);
    try {
      await action();
      onClose();
    } catch (error) {
      toast({
        title: "Message could not be deleted",
        description: (error as Error).message,
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <AlertDialog
      open={message !== null}
      onOpenChange={(isOpen) => !isOpen && onClose()}
    >
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete message?</AlertDialogTitle>
          <AlertDialogDescription>
            {canDeleteForEveryone
              ? `If you delete it for everyone, ${partnerName ? `${partnerName} sees` : "the others see"} that a message was deleted, but may have read it already.`
              : `It is only deleted for you. ${partnerName ?? "The others"} can still see it.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:space-x-0">
          <AlertDialogCancel className="mt-0" disabled={isDeleting}>
            Cancel
          </AlertDialogCancel>
          <Button
            variant={canDeleteForEveryone ? "outline" : "destructive"}
            disabled={isDeleting}
            onClick={() =>
              run(async () => {
                await service.deleteForMe(message!.id);
                onDeletedForMe(message!.id);
              })
            }
          >
            Delete for me
          </Button>
          {canDeleteForEveryone && (
            <Button
              variant="destructive"
              disabled={isDeleting}
              onClick={() =>
                run(async () =>
                  onDeletedForEveryone(
                    await service.deleteForEveryone(message!.id),
                  ),
                )
              }
            >
              Delete for everyone
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default DeleteMessageDialog;
