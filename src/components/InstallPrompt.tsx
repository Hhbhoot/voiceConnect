import { useState } from "react";
import { Download } from "lucide-react";
import InstallInstructions from "@/components/InstallInstructions";
import PromptCard from "@/components/PromptCard";
import { Button } from "@/components/ui/button";
import { install, useInstallMethod } from "@/services/install";

const DISMISSED_KEY = "voiceconnect-install-prompt-dismissed";

// Settings keeps offering this after it was dismissed here
const InstallPrompt = () => {
  const method = useInstallMethod();
  const [isDismissed, setIsDismissed] = useState(
    () => !!localStorage.getItem(DISMISSED_KEY),
  );

  if (!method || isDismissed) return null;

  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, "true");
    setIsDismissed(true);
  };

  return (
    <PromptCard
      icon={Download}
      title="Install VoiceConnect"
      description={
        method === "button" ? (
          "Open it from its own icon, like any other app."
        ) : (
          <InstallInstructions />
        )
      }
    >
      {method === "button" && (
        <Button size="sm" onClick={install}>
          Install
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={dismiss}>
        Not now
      </Button>
    </PromptCard>
  );
};

export default InstallPrompt;
