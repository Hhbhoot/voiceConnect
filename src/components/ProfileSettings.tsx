import { useEffect, useState } from "react";
import { Loader2, LogOut } from "lucide-react";
import PasswordInput from "@/components/PasswordInput";
import PhotoField from "@/components/PhotoField";
import SignOutTrigger from "@/components/SignOutTrigger";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { useCurrentUser } from "@/hooks/use-current-user";
import { describeError } from "@/lib/errors";
import { profileService } from "@/services/profile";

// New accounts get a placeholder picture; it counts as "no photo"
const hasPhoto = (avatar?: string) =>
  !!avatar && !avatar.startsWith("https://api.dicebear.com/");

const ChangePasswordDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (open) return;
    setCurrent("");
    setNext("");
    setConfirm("");
    setError("");
  }, [open]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < 6) return setError("Use at least 6 characters.");
    if (next !== confirm) return setError("The new passwords do not match.");

    setError("");
    setIsSaving(true);
    try {
      await profileService.changePassword(current, next);
      onOpenChange(false);
      toast({
        title: "Password changed",
        description: "Your other devices were signed out.",
      });
    } catch (error) {
      setError(describeError(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => !isSaving && onOpenChange(value)}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>
            This signs you out on your other devices.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="current-password">Current password</Label>
            <PasswordInput
              id="current-password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-password">New password</Label>
            <PasswordInput
              id="new-password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirm new password</Label>
            <PasswordInput
              id="confirm-password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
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
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving || !current}>
              {isSaving && <Loader2 className="animate-spin" />}
              {isSaving ? "Saving..." : "Change password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// Photo, name, email and password of the signed-in person
const ProfileSettings = () => {
  const user = useCurrentUser();
  const { toast } = useToast();
  const [email, setEmail] = useState<string>();
  const [username, setUsername] = useState(user?.username ?? "");
  const [nameError, setNameError] = useState("");
  const [isSavingName, setIsSavingName] = useState(false);
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);

  // The email is not kept on the device
  useEffect(() => {
    profileService
      .get()
      .then((profile) => setEmail(profile.email))
      .catch((error) => console.error("Error loading profile:", error));
  }, []);

  useEffect(() => setUsername(user?.username ?? ""), [user?.username]);

  const trimmed = username.trim();
  const nameChanged = trimmed !== user?.username;

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (trimmed.length < 3) return setNameError("Use at least 3 characters.");
    setNameError("");
    setIsSavingName(true);
    try {
      await profileService.update({ username: trimmed });
      toast({ title: "Name saved" });
    } catch (error) {
      setNameError(describeError(error));
    } finally {
      setIsSavingName(false);
    }
  };

  return (
    <section className="gap-8 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground lg:pt-4 lg:text-foreground">
        Profile
      </h2>
      <div className="divide-y rounded-lg border bg-card">
        <div className="p-4">
          <PhotoField
            name="Profile photo"
            avatar={<UserAvatar user={user} size="xl" />}
            hasPhoto={hasPhoto(user?.avatar)}
            isSaving={isSavingPhoto}
            onSavingChange={setIsSavingPhoto}
            onSave={profileService.setPhoto}
            onRemove={profileService.removePhoto}
          />
        </div>

        <form onSubmit={saveName} className="space-y-2 p-4" noValidate>
          <Label htmlFor="username">Name</Label>
          <div className="flex gap-2">
            <Input
              id="username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setNameError("");
              }}
              maxLength={30}
              autoComplete="username"
              aria-invalid={!!nameError}
              aria-describedby={nameError ? "username-error" : "username-help"}
            />
            <Button
              type="submit"
              variant={nameChanged ? "default" : "outline"}
              disabled={!nameChanged || isSavingName}
            >
              {isSavingName ? "Saving..." : "Save"}
            </Button>
          </div>
          {nameError ? (
            <p id="username-error" className="text-sm text-destructive">
              {nameError}
            </p>
          ) : (
            <p id="username-help" className="text-sm text-muted-foreground">
              Everyone sees this name.
            </p>
          )}
        </form>

        <div className="flex items-center justify-between gap-6 p-4">
          <div className="min-w-0">
            <p className="text-sm font-medium">Email</p>
            <p className="truncate text-sm text-muted-foreground">
              {email ?? "Loading..."}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-6 p-4">
          <div className="min-w-0">
            <p className="text-sm font-medium">Password</p>
            <p className="text-sm text-muted-foreground">
              Changing it signs out your other devices.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsPasswordOpen(true)}
          >
            Change
          </Button>
        </div>

        <div className="p-4">
          <SignOutTrigger>
            <Button variant="outline">
              <LogOut />
              Sign out
            </Button>
          </SignOutTrigger>
        </div>
      </div>
      <ChangePasswordDialog
        open={isPasswordOpen}
        onOpenChange={setIsPasswordOpen}
      />
    </section>
  );
};

export default ProfileSettings;
