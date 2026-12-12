import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import {
  ArrowLeft,
  Phone,
  User as UserIcon,
  Volume2,
  Mic,
  Bell,
  Shield,
  Info,
  Settings as SettingsIcon,
} from "lucide-react";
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
import { useToast } from "@/components/ui/use-toast";
import { authService, type User } from "@/services/auth";
import { notificationService } from "@/services/notifications";
import { disablePush, enablePush } from "@/services/push";
import {
  getSettings,
  saveSettings,
  type Settings as AppSettings,
} from "@/services/settings";

// iPhones and iPads only allow notifications for apps on the home screen
const needsInstall =
  !("Notification" in window) &&
  (/iPhone|iPad/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

const Settings = () => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<AppSettings>(getSettings);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    const user = authService.getCurrentUser();
    if (!user) {
      navigate("/");
      return;
    }
    setCurrentUser(user);
  }, [navigate]);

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
        title: "Error",
        description: "Failed to clear call history. Please try again.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50">
      {/* Header */}
      <div className="bg-white/80 backdrop-blur-sm border-b border-gray-200">
        <div className="max-w-4xl mx-auto px-4 py-4">
          <div className="flex items-center space-x-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/dashboard")}
            >
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div className="flex items-center space-x-3">
              <div className="w-8 h-8 bg-gradient-to-r from-indigo-600 to-purple-600 rounded-full flex items-center justify-center">
                <SettingsIcon className="w-4 h-4 text-white" />
              </div>
              <h1 className="text-xl font-bold text-gray-900">Settings</h1>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        {/* Profile Section */}
        <Card className="border-0 shadow-lg bg-white/80 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <UserIcon className="w-5 h-5" />
              <span>Profile</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center space-x-4">
              <Avatar className="w-16 h-16">
                <AvatarImage src={currentUser?.avatar} />
                <AvatarFallback className="text-xl bg-gradient-to-r from-indigo-500 to-purple-500 text-white">
                  {currentUser?.username?.[0]?.toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div>
                <h3 className="text-lg font-semibold text-gray-900">
                  {currentUser?.username}
                </h3>
                <p className="text-gray-500">Online</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Audio Settings */}
        <Card className="border-0 shadow-lg bg-white/80 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Volume2 className="w-5 h-5" />
              <span>Audio Settings</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Microphone Volume */}
            <div className="space-y-3">
              <div className="flex items-center space-x-2">
                <Mic className="w-4 h-4 text-gray-600" />
                <Label>Microphone Volume</Label>
                <span className="text-sm text-gray-500 ml-auto">
                  {settings.micVolume}%
                </span>
              </div>
              <Slider
                value={[settings.micVolume]}
                onValueChange={([micVolume]) => updateSettings({ micVolume })}
                max={100}
                step={1}
                className="w-full"
              />
            </div>

            <Separator />

            {/* Speaker Volume */}
            <div className="space-y-3">
              <div className="flex items-center space-x-2">
                <Volume2 className="w-4 h-4 text-gray-600" />
                <Label>Speaker Volume</Label>
                <span className="text-sm text-gray-500 ml-auto">
                  {settings.speakerVolume}%
                </span>
              </div>
              <Slider
                value={[settings.speakerVolume]}
                onValueChange={([speakerVolume]) =>
                  updateSettings({ speakerVolume })
                }
                max={100}
                step={1}
                className="w-full"
              />
            </div>
          </CardContent>
        </Card>

        {/* Call Settings */}
        <Card className="border-0 shadow-lg bg-white/80 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Phone className="w-5 h-5" />
              <span>Call Settings</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <Label>Enable Notifications</Label>
                <p className="text-sm text-gray-500">
                  Get notified about calls and messages, even when the app is
                  closed
                </p>
                {needsInstall && (
                  <p className="text-sm text-amber-700">
                    On iPhone and iPad, first add this app to your home screen:
                    tap Share, then Add to Home Screen.
                  </p>
                )}
              </div>
              <Switch
                checked={settings.notifications}
                onCheckedChange={toggleNotifications}
              />
            </div>

            <Separator />

            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <Label>Auto Answer</Label>
                <p className="text-sm text-gray-500">
                  Answer voice calls automatically after 2 seconds
                </p>
              </div>
              <Switch
                checked={settings.autoAnswer}
                onCheckedChange={(autoAnswer) => updateSettings({ autoAnswer })}
              />
            </div>
          </CardContent>
        </Card>

        {/* Privacy & Security */}
        <Card className="border-0 shadow-lg bg-white/80 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Shield className="w-5 h-5" />
              <span>Privacy & Security</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <Label>Encrypted Calls</Label>
                <p className="text-sm text-gray-500">
                  Audio and video are encrypted between you and the other person
                </p>
              </div>
              <div className="w-3 h-3 bg-green-500 rounded-full" />
            </div>

            <Separator />

            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <Label>Call History</Label>
                <p className="text-sm text-gray-500">
                  Removes calls from your history only
                </p>
              </div>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm">
                    Clear History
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
                      Clear History
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </CardContent>
        </Card>

        {/* About */}
        <Card className="border-0 shadow-lg bg-white/80 backdrop-blur-sm">
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Info className="w-5 h-5" />
              <span>About</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 text-sm text-gray-600">
              <p>
                <strong>VoiceConnect</strong> v1.0.0
              </p>
              <p>
                A modern voice calling application built with React and WebRTC
              </p>
              <p>© 2024 VoiceConnect. All rights reserved.</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Settings;
