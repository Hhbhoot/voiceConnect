// Environment configuration for VoiceConnect

// Auto-detect if we're running on localhost or network IP
const isLocalhost =
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1";

// Get the current host (IP or localhost)
const currentHost = window.location.hostname;

// Determine frontend protocol
const frontendProtocol = window.location.protocol;

// For development: Use HTTP for both frontend and backend
// This simplifies development setup - we can enable HTTPS later for network testing
const backendProtocol = "http:"; // Use HTTP for development simplicity

// Backend address for production builds, e.g. https://api.example.com
// (VITE_API_URL is the older name and still works)
const envBackendUrl = (
  import.meta.env.VITE_BACKEND_URL ||
  import.meta.env.VITE_API_URL ||
  ""
)
  .replace(/\/+$/, "")
  .replace(/\/api$/, "");

if (import.meta.env.PROD && !envBackendUrl) {
  console.error("VITE_BACKEND_URL was not set when this app was built.");
}

const backendUrl = envBackendUrl || `${backendProtocol}//${currentHost}:3001`;

// Backend server configuration. Use this for every request to the backend.
export const API_CONFIG = {
  BASE_URL: `${backendUrl}/api`,
  SOCKET_URL: backendUrl,
};

// Used for calls if the backend's list of ICE servers cannot be loaded
export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];

// Development helpers
export const DEV_INFO = {
  isLocalhost,
  currentHost,
  protocol: frontendProtocol,
  frontendUrl: `${frontendProtocol}//${currentHost}:5174`,
  backendUrl: API_CONFIG.SOCKET_URL,
};

console.log("🔧 VoiceConnect Configuration:", DEV_INFO);
