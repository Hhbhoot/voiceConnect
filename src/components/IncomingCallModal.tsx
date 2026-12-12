import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Phone, PhoneOff, Volume2, Video } from "lucide-react";

interface IncomingCallModalProps {
  isOpen: boolean;
  caller: User | null;
  isVideoCall?: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

import { authService, type User } from "@/services/auth";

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
    <Dialog open={isOpen} onOpenChange={() => {}} modal>
      <DialogContent className="sm:max-w-md [&>button]:hidden">
        <DialogHeader className="text-center pb-6">
          <DialogTitle className="text-2xl font-bold">
            Incoming Call
          </DialogTitle>
          <DialogDescription className="text-base">
            {caller.username} is calling you
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center space-y-6">
          {/* Caller Avatar with Ring Animation */}
          <div className="relative">
            <div
              className={`absolute inset-0 rounded-full ${
                isOpen ? "animate-ping" : ""
              } bg-green-400 opacity-30`}
            />
            <div
              className={`absolute inset-2 rounded-full ${
                isOpen ? "animate-pulse" : ""
              } bg-green-300 opacity-50`}
            />
            <Avatar className="relative w-24 h-24 sm:w-32 sm:h-32 ring-4 ring-green-200">
              <AvatarImage src={caller.avatar} />
              <AvatarFallback className="text-3xl sm:text-4xl bg-gradient-to-r from-green-500 to-emerald-500 text-white">
                {caller.username[0].toUpperCase()}
              </AvatarFallback>
            </Avatar>
          </div>

          {/* Caller Info */}
          <div className="text-center">
            <h3 className="text-lg sm:text-xl font-semibold text-gray-900">
              {caller.username}
            </h3>
            <p className="text-gray-500 flex items-center justify-center mt-2 text-sm sm:text-base">
              {isVideoCall ? (
                <>
                  <Video className="w-4 h-4 mr-2" />
                  Video Call
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4 mr-2" />
                  Voice Call
                </>
              )}
            </p>
          </div>

          {/* Call Actions */}
          <div className="flex items-center space-x-6 sm:space-x-8 pt-4">
            {/* Decline Button */}
            <Button
              onClick={onDecline}
              variant="destructive"
              size="lg"
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-red-500 hover:bg-red-600 active:scale-95 transition-transform"
            >
              <PhoneOff className="w-6 h-6 sm:w-8 sm:h-8" />
            </Button>

            {/* Accept Button */}
            <Button
              onClick={onAccept}
              size="lg"
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-green-500 hover:bg-green-600 active:scale-95 transition-transform animate-pulse"
            >
              <Phone className="w-6 h-6 sm:w-8 sm:h-8" />
            </Button>
          </div>

          {/* Instructions */}
          <div className="text-center text-sm text-gray-500 pt-2">
            <p>Tap to answer or decline the call</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default IncomingCallModal;
