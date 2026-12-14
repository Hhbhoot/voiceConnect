import { useEffect, useRef, useState } from "react";
import { Mic, Pause, Play, Send, Square, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

// Safari cannot record webm
const FORMATS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg"];

interface VoiceRecorderProps {
  isOpen: boolean;
  onClose: () => void;
  onVoiceSend: (recording: Blob, duration: number) => void;
}

const VoiceRecorder = ({
  isOpen,
  onClose,
  onVoiceSend,
}: VoiceRecorderProps) => {
  const [status, setStatus] = useState<
    "idle" | "recording" | "paused" | "recorded"
  >("idle");
  const [seconds, setSeconds] = useState(0);
  const [recording, setRecording] = useState<{ blob: Blob; url: string }>();
  const [isPlaying, setIsPlaying] = useState(false);
  const recorderRef = useRef<MediaRecorder>();
  const audioRef = useRef<HTMLAudioElement>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const { toast } = useToast();

  // Counts only while recording. The finished file cannot be asked for its
  // length: Chrome reports recordings as infinitely long.
  useEffect(() => {
    if (status !== "recording") return;
    const interval = setInterval(() => setSeconds((prev) => prev + 1), 1000);
    return () => clearInterval(interval);
  }, [status]);

  useEffect(() => {
    if (!recording) return;
    return () => URL.revokeObjectURL(recording.url);
  }, [recording]);

  const releaseMicrophone = () => {
    const recorder = recorderRef.current;
    recorderRef.current = undefined;
    if (!recorder) return;
    recorder.ondataavailable = null;
    recorder.onstop = null;
    if (recorder.state !== "inactive") recorder.stop();
    recorder.stream.getTracks().forEach((track) => track.stop());
  };
  useEffect(() => releaseMicrophone, []);

  const reset = () => {
    releaseMicrophone();
    setStatus("idle");
    setSeconds(0);
    setRecording(undefined);
    setIsPlaying(false);
  };

  // Also when the chat closes this window, so the microphone never stays on
  useEffect(() => {
    if (!isOpen) reset();
  }, [isOpen]);

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Closed while the browser asked for permission
      if (!isOpenRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => chunks.push(event.data);
      recorder.onstop = () => {
        const type = recorder.mimeType.split(";")[0];
        const blob = new Blob(chunks, { type });
        setRecording({ blob, url: URL.createObjectURL(blob) });
        setStatus("recorded");
        releaseMicrophone();
      };
      recorder.start();
      recorderRef.current = recorder;
      setSeconds(0);
      setStatus("recording");
    } catch (error) {
      console.error("Error starting recording:", error);
      toast({
        title: "Could not start recording",
        description: "Allow access to the microphone in your browser.",
        variant: "destructive",
      });
    }
  };

  const togglePause = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.state === "paused") {
      recorder.resume();
      setStatus("recording");
    } else {
      recorder.pause();
      setStatus("paused");
    }
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (audio?.paused) audio.play();
    else audio?.pause();
  };

  const send = () => {
    if (!recording) return;
    onVoiceSend(recording.blob, Math.max(1, seconds));
    reset();
  };

  const isRecording = status === "recording" || status === "paused";

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Voice message</DialogTitle>
          <DialogDescription>
            {status === "recorded"
              ? "Listen to it before you send it."
              : "Nothing is sent until you press Send."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center py-6" aria-live="polite">
          <p className="text-4xl font-medium tabular-nums">
            {formatDuration(seconds)}
          </p>
          <p className="mt-2 flex h-5 items-center gap-2 text-sm text-muted-foreground">
            {isRecording && (
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  status === "recording"
                    ? "bg-destructive motion-safe:animate-pulse"
                    : "bg-muted-foreground",
                )}
              />
            )}
            {status === "recording" && "Recording"}
            {status === "paused" && "Paused"}
            {status === "recorded" && "Ready to send"}
          </p>
        </div>

        <div className="flex justify-center gap-2">
          {status === "idle" && (
            <Button onClick={start}>
              <Mic />
              Start recording
            </Button>
          )}
          {isRecording && (
            <>
              <Button variant="outline" onClick={togglePause}>
                {status === "paused" ? <Mic /> : <Pause />}
                {status === "paused" ? "Resume" : "Pause"}
              </Button>
              <Button onClick={() => recorderRef.current?.stop()}>
                <Square />
                Stop
              </Button>
            </>
          )}
          {status === "recorded" && recording && (
            <>
              <audio
                ref={audioRef}
                src={recording.url}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
              />
              <Button variant="outline" onClick={reset}>
                <Trash2 />
                Delete
              </Button>
              <Button variant="outline" onClick={togglePlay}>
                {isPlaying ? <Pause /> : <Play />}
                {isPlaying ? "Pause" : "Play"}
              </Button>
              <Button onClick={send}>
                <Send />
                Send
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default VoiceRecorder;
