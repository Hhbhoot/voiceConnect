import { socketService } from "./socket";
import { API_CONFIG, DEFAULT_ICE_SERVERS } from "@/config/env";
import { authFetch } from "./auth";
import { getSettings } from "./settings";

export class WebRTCService {
  private peerConnection: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private isVideoCall: boolean = false;
  private audioContext: AudioContext | null = null;
  // Candidates found before the offer/answer was sent. The server drops
  // candidates that do not belong to a call yet. null once sending is allowed.
  private unsentCandidates: RTCIceCandidate[] | null = [];
  // Candidates received before the other side's description was applied
  private unappliedCandidates: RTCIceCandidateInit[] = [];

  async initializePeerConnection(onConnectionFailed: () => void) {
    const iceServers = await this.loadIceServers();
    this.peerConnection = new RTCPeerConnection({ iceServers });
    this.remoteStream = new MediaStream();
    this.unsentCandidates = [];
    this.unappliedCandidates = [];

    // Handle ICE candidates
    this.peerConnection.onicecandidate = (event) => {
      if (!event.candidate) return;
      if (this.unsentCandidates) {
        this.unsentCandidates.push(event.candidate);
      } else {
        this.sendCandidate(event.candidate);
      }
    };

    this.peerConnection.onconnectionstatechange = () => {
      if (this.peerConnection?.connectionState === "failed") {
        onConnectionFailed();
      }
    };

    // Handle remote stream
    this.peerConnection.ontrack = (event) => {
      event.streams[0].getTracks().forEach((track) => {
        this.remoteStream?.addTrack(track);
      });
    };

    return this.peerConnection;
  }

  private async loadIceServers(): Promise<RTCIceServer[]> {
    try {
      const response = await authFetch(
        `${API_CONFIG.BASE_URL}/calls/ice-servers`,
      );
      if (!response.ok) throw new Error(`Status ${response.status}`);
      return (await response.json()).iceServers;
    } catch (error) {
      console.error("Could not load ICE servers, using defaults:", error);
      return DEFAULT_ICE_SERVERS;
    }
  }

  private sendCandidate(candidate: RTCIceCandidate) {
    socketService.getSocket()?.emit("ice-candidate", { candidate });
  }

  // Call this right after sending the offer or answer
  startSendingCandidates() {
    const candidates = this.unsentCandidates ?? [];
    this.unsentCandidates = null;
    candidates.forEach((candidate) => this.sendCandidate(candidate));
  }

  private async applyRemoteDescription(description: RTCSessionDescriptionInit) {
    await this.peerConnection!.setRemoteDescription(description);
    const candidates = this.unappliedCandidates;
    this.unappliedCandidates = [];
    for (const candidate of candidates) {
      // One unusable candidate must not stop the call
      await this.peerConnection
        ?.addIceCandidate(candidate)
        .catch((error) => console.error("Ignored ICE candidate:", error));
    }
  }

  async getUserMedia(audioOnly: boolean = true) {
    try {
      this.isVideoCall = !audioOnly;
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: audioOnly
          ? false
          : {
              width: { min: 640, ideal: 1280, max: 1920 },
              height: { min: 480, ideal: 720, max: 1080 },
              frameRate: { ideal: 30, max: 60 },
            },
      });
      return this.localStream;
    } catch (error) {
      console.error("Error accessing media devices:", error);
      throw error;
    }
  }

  async addLocalStreamToPeer() {
    const stream = this.localStream;
    if (!stream) return;

    for (const track of stream.getTracks()) {
      const outgoing =
        track.kind === "audio" ? await this.applyMicVolume(track) : track;
      this.peerConnection?.addTrack(outgoing, stream);
    }
  }

  // Returns a copy of the microphone track at the volume chosen in Settings.
  // Muting the original track also silences the copy.
  private async applyMicVolume(
    track: MediaStreamTrack,
  ): Promise<MediaStreamTrack> {
    const { micVolume } = getSettings();
    if (micVolume === 100) return track;

    const context = new AudioContext();
    this.audioContext = context;
    // Browsers may refuse to start audio processing without a recent click
    await Promise.race([
      context.resume(),
      new Promise((resolve) => setTimeout(resolve, 500)),
    ]);
    if (context.state !== "running") return track;

    const gain = context.createGain();
    gain.gain.value = micVolume / 100;
    const destination = context.createMediaStreamDestination();
    context
      .createMediaStreamSource(new MediaStream([track]))
      .connect(gain)
      .connect(destination);
    return destination.stream.getAudioTracks()[0];
  }

  async createOffer() {
    if (!this.peerConnection)
      throw new Error("Peer connection not initialized");

    const offer = await this.peerConnection.createOffer();
    await this.peerConnection.setLocalDescription(offer);
    return offer;
  }

  async createAnswer(offer: RTCSessionDescriptionInit) {
    if (!this.peerConnection)
      throw new Error("Peer connection not initialized");

    await this.applyRemoteDescription(offer);
    const answer = await this.peerConnection.createAnswer();
    await this.peerConnection.setLocalDescription(answer);
    return answer;
  }

  async handleAnswer(answer: RTCSessionDescriptionInit) {
    if (!this.peerConnection)
      throw new Error("Peer connection not initialized");
    await this.applyRemoteDescription(answer);
  }

  async handleIceCandidate(candidate: RTCIceCandidateInit) {
    if (!this.peerConnection?.remoteDescription) {
      this.unappliedCandidates.push(candidate);
      return;
    }
    await this.peerConnection.addIceCandidate(candidate);
  }

  toggleMute() {
    if (this.localStream) {
      const audioTrack = this.localStream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        return !audioTrack.enabled;
      }
    }
    return false;
  }

  toggleVideo() {
    if (this.localStream) {
      const videoTrack = this.localStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        return !videoTrack.enabled;
      }
    }
    return false;
  }

  async switchCamera() {
    if (!this.isVideoCall || !this.localStream) return;

    try {
      const videoTrack = this.localStream.getVideoTracks()[0];
      if (videoTrack) {
        const constraints = videoTrack.getConstraints();
        // @ts-ignore - facingMode might not be in constraints type
        const currentFacingMode = constraints.facingMode || "user";
        const newFacingMode =
          currentFacingMode === "user" ? "environment" : "user";

        const newStream = await navigator.mediaDevices.getUserMedia({
          video: {
            ...constraints,
            facingMode: newFacingMode,
          },
        });

        // Replace video track
        const newVideoTrack = newStream.getVideoTracks()[0];
        const sender = this.peerConnection
          ?.getSenders()
          .find((s) => s.track && s.track.kind === "video");

        if (sender && newVideoTrack) {
          await sender.replaceTrack(newVideoTrack);
        }

        // Update local stream
        videoTrack.stop();
        this.localStream.removeTrack(videoTrack);
        this.localStream.addTrack(newVideoTrack);

        return this.localStream;
      }
    } catch (error) {
      console.error("Error switching camera:", error);
      throw error;
    }
  }

  isVideoCallActive() {
    return this.isVideoCall;
  }

  getRemoteStream() {
    return this.remoteStream;
  }

  getCurrentLocalStream() {
    return this.localStream;
  }

  endCall() {
    // Close peer connection
    if (this.peerConnection) {
      this.peerConnection.close();
      this.peerConnection = null;
    }

    // Stop local stream
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => track.stop());
      this.localStream = null;
    }

    this.audioContext?.close();
    this.audioContext = null;

    // Clear remote stream
    this.remoteStream = null;
    this.unsentCandidates = [];
    this.unappliedCandidates = [];
  }
}

export const webrtcService = new WebRTCService();
