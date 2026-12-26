import { useNavigate } from "react-router-dom";
import { useSocket } from "@/contexts/SocketContext";
import { authService } from "@/services/auth";
import { outbox } from "@/services/outbox";
import { disablePush } from "@/services/push";

export const useSignOut = () => {
  const navigate = useNavigate();
  const { disconnectSocket } = useSocket();

  return () => {
    disablePush(); // Needs the login token, so before logging out
    outbox.clear();
    authService.logout();
    disconnectSocket();
    navigate("/");
  };
};
