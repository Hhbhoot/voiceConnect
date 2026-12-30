import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import InstallInstructions from "@/components/InstallInstructions";
import PageHeader from "@/components/PageHeader";
import DeleteAccount from "@/components/DeleteAccount";
import ProfileSettings from "@/components/ProfileSettings";
import UserAvatar from "@/components/UserAvatar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { useBlocks } from "@/contexts/BlockContext";
import { authService } from "@/services/auth";
import { install, useInstallMethod } from "@/services/install";
import { notificationService } from "@/services/notifications";
import { profileService } from "@/services/profile";
import { disablePush, enablePush } from "@/services/push";
import {
  getSettings,
  saveSettings,
  type Settings as AppSettings,
} from "@/services/settings";

const Section = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <section className="gap-8 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
    <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground lg:pt-4 lg:text-foreground">
      {title}
    </h2>
    <div className="divide-y rounded-lg border bg-card">{children}</div>
  </section>
);

interface RowProps {
  id?: string; // Of the control, to connect it to its label
  label: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
}

const Row = ({ id, label, description, children }: RowProps) => (
  <div
    className={cn(
      "flex items-center justify-between gap-6 p-4",
      !description && "tight:flex-wrap tight:gap-2",
    )}
  >
    <div className="min-w-0">
      <Label htmlFor={id} id={id && `${id}-label`} className="leading-normal">
        {label}
      </Label>
      {description && (
        <div className="text-sm text-muted-foreground">{description}</div>
      )}
    </div>
    {children && <div className="max-w-full shrink-0">{children}</div>}
  </div>
);

interface VolumeRowProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
}

const VolumeRow = ({ label, value, onChange }: VolumeRowProps) => (
  <div className="p-4">
    <div className="mb-3 flex items-center justify-between text-sm">
      <span className="font-medium">{label}</span>
      <span className="tabular-nums text-muted-foreground">{value}%</span>
    </div>
    <Slider
      aria-label={label}
      value={[value]}
      onValueChange={([next]) => onChange(next)}
      max={100}
      step={5}
    />
  </div>
);

const BlockedPeople = () => {
  const { blocked, status, isSaving, reload, unblock } = useBlocks();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const pressedRef = useRef<HTMLButtonElement | null>(null);

  // The button that was pressed is gone, or was disabled if unblocking failed.
  // Continue from there instead of the top of the page, unless the user has
  // moved on.
  useEffect(() => {
    const pressed = pressedRef.current;
    if (isSaving || !pressed) return;
    pressedRef.current = null;
    if (document.activeElement !== document.body) return;
    (pressed.isConnected ? pressed : headingRef.current)?.focus();
  }, [isSaving]);

  return (
    <div className="p-4">
      <h3
        ref={headingRef}
        tabIndex={-1}
        className="rounded-sm text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Blocked people
      </h3>
      {status === "loading" && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading...
        </p>
      )}
      {status === "error" && (
        <div className="flex items-center justify-between gap-6">
          <p className="text-sm text-muted-foreground">
            The list could not be loaded.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={reload}
          >
            Try again
          </Button>
        </div>
      )}
      {status === "ready" && blocked.length === 0 && (
        <p className="text-sm text-muted-foreground">
          You haven't blocked anyone.
        </p>
      )}
      {blocked.length > 0 && (
        <ul className="mt-3 space-y-3">
          {blocked.map((person) => (
            <li key={person.id} className="flex items-center gap-3">
              <UserAvatar user={person} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm">
                {person.username}
              </span>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Unblock ${person.username}`}
                onClick={(event) => {
                  pressedRef.current = event.currentTarget;
                  unblock(person);
                }}
                disabled={isSaving}
              >
                Unblock
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

// Saved in the account, unlike the settings of this device
const ReadReceipts = () => {
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [enabled, setEnabled] = useState<boolean>();
  const isSavingRef = useRef(false);
  const { toast } = useToast();

  const load = async () => {
    setStatus("loading");
    try {
      setEnabled((await profileService.get()).readReceipts);
      setStatus("ready");
    } catch (error) {
      console.error("Read receipts error:", error);
      setStatus("error");
    }
  };

  useEffect(() => {
    load();
  }, []);

  // The switch stays enabled while saving, to keep the keyboard focus on it
  const save = async (readReceipts: boolean) => {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setEnabled(readReceipts);
    try {
      await profileService.update({ readReceipts });
    } catch (error) {
      console.error("Read receipts error:", error);
      setEnabled(!readReceipts);
      toast({
        title: "Read receipts were not changed",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      isSavingRef.current = false;
    }
  };

  // The server is older than this app
  if (status === "ready" && enabled === undefined) return null;

  return (
    <Row
      id="read-receipts"
      label="Read receipts"
      description={
        status === "error"
          ? "This setting could not be loaded."
          : "Others see when you read their messages. If you turn this off, you won't see when they read yours either."
      }
    >
      {status === "loading" && (
        <span role="status" className="text-sm text-muted-foreground">
          Loading...
        </span>
      )}
      {status === "error" && (
        <Button variant="outline" size="sm" onClick={load}>
          Try again
        </Button>
      )}
      {status === "ready" && (
        <Switch id="read-receipts" checked={enabled} onCheckedChange={save} />
      )}
    </Row>
  );
};

const InstallApp = () => {
  const method = useInstallMethod();
  if (!method) return null;
  return (
    <Section title="App">
      <Row
        label="Install VoiceConnect"
        description={
          method === "button" ? (
            "Open it from its own icon, like any other app."
          ) : (
            <InstallInstructions />
          )
        }
      >
        {method === "button" && (
          <Button variant="outline" size="sm" onClick={install}>
            Install
          </Button>
        )}
      </Row>
    </Section>
  );
};

const Settings = () => {
  const { theme, setTheme } = useTheme();
  const [settings, setSettings] = useState<AppSettings>(getSettings);
  const { toast } = useToast();
  // iPhones and iPads only allow notifications for installed apps
  const needsInstall =
    useInstallMethod() === "instructions" && !("Notification" in window);

  const updateSettings = (changes: Partial<AppSettings>) => {
    const updated = { ...settings, ...changes };
    setSettings(updated);
    saveSettings(updated);
  };

  const toggleNotifications = async (enabled: boolean) => {
    updateSettings({ notifications: enabled });
    if (!enabled) {
      await disablePush();
    } else if (await notificationService.requestPermission()) {
      await enablePush();
    } else {
      toast({
        title: "Notifications are blocked",
        description: "Allow notifications for this site in your browser.",
        variant: "destructive",
      });
    }
  };

  const clearCallHistory = async () => {
    try {
      await authService.clearCallHistory();
      toast({ title: "Call history cleared" });
    } catch (error) {
      console.error("Clear call history error:", error);
      toast({
        title: "Call history was not cleared",
        description: "Please try again.",
        variant: "destructive",
      });
    }
  };

  return (
    <>
      <PageHeader title="Settings" />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl space-y-8 lg:max-w-[100rem] px-4 py-6 sm:px-6">
          <ProfileSettings />

          <Section title="Appearance">
            <Row label="Theme">
              <Tabs value={theme} onValueChange={setTheme}>
                <TabsList
                  aria-label="Theme"
                  className="tight:h-auto tight:flex-wrap"
                >
                  <TabsTrigger value="light">Light</TabsTrigger>
                  <TabsTrigger value="dark">Dark</TabsTrigger>
                  <TabsTrigger value="system">Auto</TabsTrigger>
                </TabsList>
              </Tabs>
            </Row>
          </Section>

          <InstallApp />

          <Section title="Notifications and calls">
            <Row
              id="notifications"
              label="Notifications"
              description={
                <>
                  Calls and messages, even when the app is closed.
                  {needsInstall && (
                    <span className="mt-1 block text-foreground">
                      On iPhone and iPad, install the app first, as described
                      above.
                    </span>
                  )}
                </>
              }
            >
              <Switch
                id="notifications"
                checked={settings.notifications}
                onCheckedChange={toggleNotifications}
              />
            </Row>
            <Row
              id="auto-answer"
              label="Auto answer"
              description="Answers voice calls after 2 seconds."
            >
              <Switch
                id="auto-answer"
                checked={settings.autoAnswer}
                onCheckedChange={(autoAnswer) => updateSettings({ autoAnswer })}
              />
            </Row>
          </Section>

          <Section title="Sound in calls">
            <VolumeRow
              label="Microphone"
              value={settings.micVolume}
              onChange={(micVolume) => updateSettings({ micVolume })}
            />
            <VolumeRow
              label="Speaker"
              value={settings.speakerVolume}
              onChange={(speakerVolume) => updateSettings({ speakerVolume })}
            />
          </Section>

          <Section title="Privacy">
            <ReadReceipts />
            <Row
              label="Call history"
              description="Clears your own list. The people you called keep theirs."
            >
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm">
                    Clear
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      Clear your call history?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      This cannot be undone. The people you called will still
                      see these calls in their own history.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={clearCallHistory}>
                      Clear history
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </Row>
            <BlockedPeople />
          </Section>

          <Section title="Account">
            <Row
              label="Delete account"
              description="Deletes your profile and your chats for good."
            >
              <DeleteAccount />
            </Row>
          </Section>
        </div>
      </div>
    </>
  );
};

export default Settings;
