import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { useSocket } from "@/contexts/SocketContext";

// Short interruptions are normal, e.g. while the page loads
const DELAY = 2000;

const ConnectionBanner = () => {
  const { isConnected } = useSocket();
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (isConnected) {
      setIsVisible(false);
      return;
    }
    const timeout = setTimeout(() => setIsVisible(true), DELAY);
    return () => clearTimeout(timeout);
  }, [isConnected]);

  return (
    <div role="status">
      {isVisible && (
        <p className="flex items-center justify-center gap-2 bg-warning px-4 py-2 text-sm text-warning-foreground">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
          No connection. Trying to reconnect...
        </p>
      )}
    </div>
  );
};

export default ConnectionBanner;
