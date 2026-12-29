import { useEffect, useRef, useState } from "react";
import { AlertCircle, Download, Pause, Play } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import { downloadFile } from "@/lib/download";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

const RATES = [1, 1.5, 2];

interface VoiceMessageProps {
  audioUrl: string;
  duration: number;
  info: React.ReactNode; // Below the controls
}

const VoiceMessage = ({ audioUrl, duration, info }: VoiceMessageProps) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [hasError, setHasError] = useState(false);
  const [rate, setRate] = useState(1);
  const { toast } = useToast();

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate]);

  // The recording was uploaded: the browser stops playing the local one
  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
  }, [audioUrl]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) audio.play().catch(() => setHasError(true));
    else audio.pause();
  };

  const seek = (time: number) => {
    if (audioRef.current) audioRef.current.currentTime = time;
    setCurrentTime(time);
  };

  const download = () =>
    downloadFile(audioUrl, "voice-message").catch((error) => {
      console.error("Download error:", error);
      toast({
        title: "Download failed",
        description: "Please try again.",
        variant: "destructive",
      });
    });

  if (hasError) {
    return (
      <div className="px-3 py-2 text-sm">
        <p className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          This voice message can't be played.
        </p>
        <div className="mt-1 flex justify-end">{info}</div>
      </div>
    );
  }

  const buttonStyle = cn(
    "flex shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current",
    "hover:bg-foreground/10",
  );

  return (
    <div className="w-72 max-w-full p-2">
      <div className="flex items-center gap-2">
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="metadata"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => setCurrentTime(0)}
          onError={() => setHasError(true)}
        />
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? "Pause" : "Play voice message"}
          className={cn(
            buttonStyle,
            "h-9 w-9",
            "bg-primary text-primary-foreground hover:bg-primary/90",
          )}
        >
          {isPlaying ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          )}
        </button>
        <input
          type="range"
          aria-label="Position"
          min={0}
          max={duration || 1}
          step={0.1}
          value={Math.min(currentTime, duration || 1)}
          onChange={(e) => seek(Number(e.target.value))}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-[hsl(var(--highlight))]"
        />
        <span className="w-9 shrink-0 text-right text-xs tabular-nums">
          {formatDuration(currentTime > 0 ? currentTime : duration)}
        </span>
        {isPlaying ? (
          <button
            type="button"
            onClick={() => setRate(RATES[(RATES.indexOf(rate) + 1) % 3])}
            aria-label={`Speed ${rate}x`}
            className={cn(buttonStyle, "h-7 w-8 text-xs font-medium")}
          >
            {rate}x
          </button>
        ) : (
          <button
            type="button"
            onClick={download}
            aria-label="Download voice message"
            className={cn(buttonStyle, "h-7 w-8")}
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="flex justify-end px-1">{info}</div>
    </div>
  );
};

export default VoiceMessage;
