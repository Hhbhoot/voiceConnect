import { useEffect } from "react";
import { Phone, PhoneOff, Video } from "lucide-react";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { User } from "@/services/auth";

interface IncomingCallModalProps {
  isOpen: boolean;
  caller: User | null;
  isVideoCall?: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

const IncomingCallModal = ({
  isOpen,
  caller,
  isVideoCall = false,
  onAccept,
  onDecline,
}: IncomingCallModalProps) => {
  // Ring until the call is answered, declined or given up. The server stops the
  // call if nobody answers.
  useEffect(() => {
    if (!isOpen) return;

    const audioContext = new (window.AudioContext ||
      (window as any).webkitAudioContext)();

    const playTone = (frequency: number, delay: number) => {
      const duration = 0.5;
      const start = audioContext.currentTime + delay;
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();

      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);

      oscillator.frequency.setValueAtTime(frequency, start);
      oscillator.type = "sine";

      gainNode.gain.setValueAtTime(0, start);
      gainNode.gain.linearRampToValueAtTime(0.1, start + 0.1);
      gainNode.gain.linearRampToValueAtTime(0, start + duration);

      oscillator.start(start);
      oscillator.stop(start + duration);
    };

    // Classic phone ring pattern
    const ring = () => {
      playTone(800, 0);
      playTone(600, 0.6);
      playTone(800, 1.2);
      playTone(600, 1.8);
    };

    ring();
    const interval = setInterval(ring, 3000);

    return () => {
      clearInterval(interval);
      audioContext.close();
    };
  }, [isOpen]);

  if (!caller) return null;

  return (
    <Dialog open={isOpen}>
      <DialogContent
        // Not on a button: someone typing could answer or decline by accident
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        className="max-w-[calc(100%-2rem)] rounded-lg p-8 text-center outline-none sm:max-w-sm [&>button]:hidden"
      >
        <div className="relative mx-auto mb-2">
          <span className="absolute inset-0 rounded-full bg-success motion-safe:animate-pulse-ring" />
          <UserAvatar user={caller} size="2xl" />
        </div>
        <div className="mt-2">
          <DialogTitle className="text-xl">{caller.username}</DialogTitle>
          <DialogDescription className="mt-1">
            Incoming {isVideoCall ? "video" : "voice"} call
          </DialogDescription>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Button variant="destructive" size="lg" onClick={onDecline}>
            <PhoneOff />
            Decline
          </Button>
          <Button
            size="lg"
            onClick={onAccept}
            className="bg-success text-success-foreground hover:bg-success/90"
          >
            {isVideoCall ? <Video /> : <Phone />}
            Answer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default IncomingCallModal;
