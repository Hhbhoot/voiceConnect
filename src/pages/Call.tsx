import { useState, useEffect, useRef } from "react";
import {
  Mic,
  MicOff,
  PhoneOff,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  type LucideIcon,
} from "lucide-react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import ConnectionBanner from "@/components/ConnectionBanner";
import UserAvatar from "@/components/UserAvatar";
import { useToast } from "@/components/ui/use-toast";
import { useSocket } from "@/contexts/SocketContext";
import { describeCameraError } from "@/lib/camera";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { authService, type User } from "@/services/auth";
import { getSettings } from "@/services/settings";
import { webrtcService } from "@/services/webrtc";

interface CallState {
  targetUser: User;
  offer?: RTCSessionDescriptionInit;
  isIncoming: boolean;
  isVideoCall?: boolean;
}

const UNAVAILABLE_MESSAGES: Record<string, string> = {
  offline: "is offline right now",
  busy: "is on another call",
  "no-answer": "didn't answer",
  blocked: "is blocked. Unblock them to call.",
  "not-contact": "is not one of your contacts yet",
};

interface ControlProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  isOff?: boolean; // Switched off, e.g. a muted microphone
  className?: string;
}

const Control = ({
  icon: Icon,
  label,
  onClick,
  isOff = false,
  className,
}: ControlProps) => (
  <button
    type="button"
    onClick={onClick}
    className="group flex w-16 flex-col items-center gap-2 rounded-md text-xs text-white/80 focus-visible:outline-none"
  >
    <span
      className={cn(
        "flex h-14 w-14 items-center justify-center rounded-full transition-colors group-focus-visible:ring-2 group-focus-visible:ring-white",
        isOff
          ? "bg-white text-slate-900 group-hover:bg-white/90"
          : "bg-white/15 text-white group-hover:bg-white/25",
        className,
      )}
    >
      <Icon className="h-6 w-6" aria-hidden />
    </span>
    {label}
  </button>
);

const Call = () => {
  const state = useLocation().state as CallState | null;

  // Opened directly, without choosing someone to call
  if (!state?.targetUser) return <Navigate to="/dashboard" replace />;

  return <CallScreen {...state} />;
};

const CallScreen = ({
  targetUser,
  offer,
  isIncoming,
  isVideoCall = false,
}: CallState) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { socket } = useSocket();

  const [callStatus, setCallStatus] = useState<
    "connecting" | "connected" | "ended"
  >("connecting");
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOn, setIsVideoOn] = useState(isVideoCall);
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);
  // A back camera is not shown mirrored
  const [isBackCamera, setIsBackCamera] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [callDuration, setCallDuration] = useState(0);

  const durationInterval = useRef<NodeJS.Timeout>();
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const callEndedRef = useRef(false);
  const signalSentRef = useRef(false);

  useEffect(() => {
    if (!authService.getCurrentUser()) {
      navigate("/");
      return;
    }
    // Still connecting, e.g. right after a page reload
    if (!socket) return;

    callEndedRef.current = false;
    signalSentRef.current = false;

    // Socket event listeners
    socket.on("call-answered", handleCallAnswered);
    socket.on("call-ended", handleCallEnded);
    socket.on("call-rejected", handleCallRejected);
    socket.on("call-unavailable", handleCallUnavailable);
    socket.on("ice-candidate", handleIceCandidate);
    socket.on("connect", handleReconnect);

    initializeCall();

    return () => {
      // Cleanup listeners
      socket.off("call-answered", handleCallAnswered);
      socket.off("call-ended", handleCallEnded);
      socket.off("call-rejected", handleCallRejected);
      socket.off("call-unavailable", handleCallUnavailable);
      socket.off("ice-candidate", handleIceCandidate);
      socket.off("connect", handleReconnect);

      // End call if not already ended (e.g. user pressed back)
      stopCall(true);
    };
  }, [socket]);

  // Voice calls play through the audio element, video calls through the video
  useEffect(() => {
    const volume = getSettings().speakerVolume / 100;
    for (const element of [remoteAudioRef.current, remoteVideoRef.current]) {
      if (!element) continue;
      element.volume = volume;
      element.muted = !isSpeakerOn;
    }
  }, [isSpeakerOn]);

  const initializeCall = async () => {
    try {
      await webrtcService.initializePeerConnection(handleConnectionFailed);
      const localStream = await webrtcService.getUserMedia(!isVideoCall);

      // The call may have ended while waiting for the microphone permission
      if (callEndedRef.current) {
        webrtcService.endCall();
        return;
      }

      // Setup local media
      if (isVideoCall && localVideoRef.current) {
        localVideoRef.current.srcObject = localStream;
      }

      await webrtcService.addLocalStreamToPeer();
      webrtcService
        .canSwitchCamera()
        .then(setCanSwitchCamera)
        .catch(() => setCanSwitchCamera(false));

      if (isIncoming && offer) {
        // Answer incoming call
        const answer = await webrtcService.createAnswer(offer);
        if (callEndedRef.current) return;
        socket?.emit("answer-call", {
          targetUserId: targetUser.id,
          answer,
          isVideoCall,
        });
        markConnected();
      } else {
        // Make outgoing call
        const newOffer = await webrtcService.createOffer();
        if (callEndedRef.current) return;
        socket?.emit("call-user", {
          targetUserId: targetUser.id,
          offer: newOffer,
          isVideoCall,
        });
      }
      signalSentRef.current = true;
      webrtcService.startSendingCandidates();
    } catch (error) {
      // Hanging up while connecting also lands here
      if (callEndedRef.current) return;
      console.error("Error initializing call:", error);
      toast({
        title: "Call could not start",
        description:
          "Allow access to the microphone and camera in your browser.",
        variant: "destructive",
      });
      endCall();
    }
  };

  // The call was answered: the timer starts now, not while ringing
  const markConnected = () => {
    setCallStatus("connected");
    attachRemoteStream();

    const answeredAt = Date.now();
    clearInterval(durationInterval.current);
    durationInterval.current = setInterval(() => {
      setCallDuration(Math.floor((Date.now() - answeredAt) / 1000));
    }, 1000);
  };

  const attachRemoteStream = () => {
    const remoteStream = webrtcService.getRemoteStream();
    if (remoteStream) {
      if (remoteAudioRef.current && !isVideoCall) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
      if (isVideoCall && remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
    }
  };

  const handleCallAnswered = async (data: {
    answer: RTCSessionDescriptionInit;
  }) => {
    try {
      await webrtcService.handleAnswer(data.answer);
      markConnected();
    } catch (error) {
      console.error("Error handling answer:", error);
    }
  };

  const handleCallEnded = () => {
    setCallStatus("ended");
    endCall(false); // Don't notify server as they already know
  };

  const handleCallRejected = () => {
    toast({
      title: "Call declined",
      description: `${targetUser.username} declined your call`,
      variant: "destructive",
    });
    endCall(false);
  };

  const handleCallUnavailable = ({ reason }: { reason: string }) => {
    const message = UNAVAILABLE_MESSAGES[reason];
    toast({
      title: "Call not connected",
      description: message
        ? `${targetUser.username} ${message}`
        : "Something went wrong. Please try again.",
      variant: "destructive",
    });
    endCall(false);
  };

  const handleConnectionFailed = () => {
    toast({
      title: "Connection lost",
      description: "The call could not be connected over this network.",
      variant: "destructive",
    });
    endCall();
  };

  // Audio and video keep flowing while the server connection is down
  const handleReconnect = () => {
    if (signalSentRef.current && !callEndedRef.current) {
      socket?.emit("resume-call");
    }
  };

  const handleIceCandidate = async (data: {
    candidate: RTCIceCandidateInit;
  }) => {
    try {
      await webrtcService.handleIceCandidate(data.candidate);
    } catch (error) {
      console.error("Error handling ICE candidate:", error);
    }
  };

  const toggleMute = () => {
    const muted = webrtcService.toggleMute();
    setIsMuted(muted);
  };

  const toggleSpeaker = () => {
    setIsSpeakerOn(!isSpeakerOn);
  };

  const toggleVideo = () => {
    const videoDisabled = webrtcService.toggleVideo();
    setIsVideoOn(!videoDisabled);
  };

  const showOwnVideo = () => {
    const track = webrtcService.getCurrentLocalStream()?.getVideoTracks()[0];
    // A new stream object, so that every browser shows the new camera
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = track ? new MediaStream([track]) : null;
    }
    setIsBackCamera(webrtcService.getCameraFacing() === "environment");
  };

  const switchCamera = async () => {
    if (isSwitchingCamera) return;
    setIsSwitchingCamera(true);
    try {
      await webrtcService.switchCamera();
    } catch (error) {
      toast({
        title: "Could not switch camera",
        description: describeCameraError(error),
        variant: "destructive",
      });
    } finally {
      if (!webrtcService.hasLiveCamera()) setIsVideoOn(false);
      showOwnVideo();
      setIsSwitchingCamera(false);
    }
  };

  // Releases the microphone, camera and connection
  const stopCall = (notifyServer: boolean) => {
    if (callEndedRef.current) return;
    callEndedRef.current = true;

    if (notifyServer) {
      socket?.emit("end-call", { targetUserId: targetUser.id });
    }
    webrtcService.endCall();
    clearInterval(durationInterval.current);
  };

  const endCall = (notifyServer = true) => {
    if (callEndedRef.current) return;
    stopCall(notifyServer);
    // Replace, so that "back" does not call this person again
    navigate("/dashboard", { replace: true });
  };

  const statusText = {
    connecting: isIncoming ? "Connecting..." : "Calling...",
    connected: formatDuration(callDuration),
    ended: "Call ended",
  }[callStatus];
  const showsRemoteVideo = isVideoCall && callStatus === "connected";

  return (
    <main className="dark fixed inset-0 flex flex-col bg-[radial-gradient(circle_at_50%_15%,hsl(248_48%_28%),hsl(243_46%_13%)_65%)] text-white">
      <ConnectionBanner />
      <audio ref={remoteAudioRef} autoPlay />

      <div className="relative min-h-0 flex-1">
        {isVideoCall && (
          <>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={cn(
                "absolute inset-0 h-full w-full object-contain",
                !showsRemoteVideo && "invisible",
              )}
            />
            <div className="absolute right-4 top-4 z-10 aspect-[3/4] w-24 overflow-hidden rounded-2xl bg-slate-800 shadow-lg ring-1 ring-white/15 sm:aspect-video sm:w-52">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={cn(
                  "h-full w-full object-cover",
                  !isBackCamera && "-scale-x-100",
                  !isVideoOn && "invisible",
                )}
              />
              {!isVideoOn && (
                <span className="absolute inset-0 flex items-center justify-center">
                  <VideoOff className="h-6 w-6 text-white/60" aria-hidden />
                  <span className="sr-only">Your camera is off</span>
                </span>
              )}
            </div>
          </>
        )}

        {showsRemoteVideo ? (
          <div className="absolute left-4 top-4 rounded-lg bg-black/50 px-4 py-2.5">
            <h1 className="text-sm font-medium">{targetUser.username}</h1>
            <p className="text-sm tabular-nums text-white/70">{statusText}</p>
          </div>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            <div className="relative">
              {callStatus === "connecting" && (
                <span className="absolute inset-0 rounded-full bg-white/40 motion-safe:animate-pulse-ring" />
              )}
              <UserAvatar user={targetUser} size="2xl" />
            </div>
            <h1 className="mt-8 text-3xl font-semibold tracking-tight short:mt-5 short:text-2xl">
              {targetUser.username}
            </h1>
            <p
              className="mt-2 tabular-nums text-white/70"
              role={callStatus === "connected" ? undefined : "status"}
            >
              {statusText}
            </p>
          </div>
        )}
      </div>

      <div className="flex shrink-0 justify-center gap-2 px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6 sm:gap-4 short:pb-4 short:pt-3">
        <Control
          icon={isMuted ? MicOff : Mic}
          label={isMuted ? "Unmute" : "Mute"}
          onClick={toggleMute}
          isOff={isMuted}
        />
        <Control
          icon={isSpeakerOn ? Volume2 : VolumeX}
          label={isSpeakerOn ? "Sound off" : "Sound on"}
          onClick={toggleSpeaker}
          isOff={!isSpeakerOn}
        />
        {isVideoCall && (
          <>
            <Control
              icon={isVideoOn ? Video : VideoOff}
              label={isVideoOn ? "Stop video" : "Start video"}
              onClick={toggleVideo}
              isOff={!isVideoOn}
            />
            {canSwitchCamera && (
              <Control
                icon={SwitchCamera}
                label={isSwitchingCamera ? "Switching" : "Flip"}
                onClick={switchCamera}
              />
            )}
          </>
        )}
        <Control
          icon={PhoneOff}
          label="End"
          onClick={() => endCall()}
          className="bg-red-600 group-hover:bg-red-500"
        />
      </div>
    </main>
  );
};

export default Call;
