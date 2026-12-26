import { useEffect, useState } from "react";
import { authService, USER_CHANGED_EVENT } from "@/services/auth";

// The signed-in user, updated when they change their name or photo
export const useCurrentUser = () => {
  const [user, setUser] = useState(authService.getCurrentUser);

  useEffect(() => {
    const update = () => setUser(authService.getCurrentUser());
    window.addEventListener(USER_CHANGED_EVENT, update);
    // Changes made in another tab
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(USER_CHANGED_EVENT, update);
      window.removeEventListener("storage", update);
    };
  }, []);

  return user;
};
