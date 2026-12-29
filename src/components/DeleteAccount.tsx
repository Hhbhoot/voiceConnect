import { useState } from "react";
import { Loader2 } from "lucide-react";
import PasswordInput from "@/components/PasswordInput";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { useSignOut } from "@/hooks/use-sign-out";
import { describeError } from "@/lib/errors";
import { profileService } from "@/services/profile";

const DeleteAccount = () => {
  const signOut = useSignOut();
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  const setOpen = (open: boolean) => {
    if (isDeleting) return;
    setPassword("");
    setError("");
    setIsOpen(open);
  };

  const deleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsDeleting(true);
    try {
      await profileService.deleteAccount(password);
      signOut();
      toast({ title: "Your account was deleted" });
    } catch (error) {
      setError(describeError(error));
      setIsDeleting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="text-destructive">
          Delete
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete your account?</DialogTitle>
          <DialogDescription>This cannot be undone.</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Your profile, contacts and settings are deleted.</li>
          <li>
            Your chats are deleted with all their messages, photos and
            recordings, also for the people you wrote with.
          </li>
          <li>
            People you called keep the call in their history, without your name.
          </li>
          <li>Reports about a person are kept, to protect others.</li>
        </ul>
        <form onSubmit={deleteAccount} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="delete-password">Your password</Label>
            <PasswordInput
              id="delete-password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={isDeleting || !password}
            >
              {isDeleting && <Loader2 className="animate-spin" />}
              {isDeleting ? "Deleting..." : "Delete account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default DeleteAccount;
