import { useState } from "react";
import { Slot } from "@radix-ui/react-slot";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useSignOut } from "@/hooks/use-sign-out";
import { outbox } from "@/services/outbox";

// Makes the button inside sign the user out. Asks first if that would delete
// messages that were not sent yet.
const SignOutTrigger = ({ children }: { children: React.ReactNode }) => {
  const signOut = useSignOut();
  const [unsent, setUnsent] = useState(0);
  const [isAsking, setIsAsking] = useState(false);

  const start = async () => {
    const count = await outbox.countUnsent();
    setUnsent(count);
    if (count > 0) setIsAsking(true);
    else signOut();
  };

  return (
    <>
      <Slot onClick={start}>{children}</Slot>
      <AlertDialog open={isAsking} onOpenChange={setIsAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Sign out and delete unsent messages?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {unsent === 1
                ? "1 message was not sent yet. It is only on this device and will be deleted."
                : `${unsent} messages were not sent yet. They are only on this device and will be deleted.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={signOut}>Sign out</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default SignOutTrigger;
