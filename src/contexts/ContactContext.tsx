import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/components/ui/use-toast";
import { useSocket } from "@/contexts/SocketContext";
import { describeError } from "@/lib/errors";
import { authService } from "@/services/auth";
import {
  contactService,
  type ContactRequests,
  type Person,
} from "@/services/contacts";

interface ContactContextType extends ContactRequests {
  hasFailed: boolean; // They could not be loaded
  reload: () => Promise<void>;
  isSaving: boolean; // A change is on its way to the server
  version: number; // Increased after every change made here
  add: (person: Person) => Promise<void>;
  accept: (person: Person) => Promise<void>;
  decline: (person: Person) => Promise<void>;
  withdraw: (person: Person) => Promise<void>;
  remove: (person: Person) => Promise<void>;
}

interface ContactsChanged {
  news?: "request" | "accepted";
  user?: Person;
}

const NO_REQUESTS: ContactRequests = { incoming: [], outgoing: [] };

const ContactContext = createContext<ContactContextType | undefined>(undefined);

export const useContacts = () => {
  const context = useContext(ContactContext);
  if (context === undefined) {
    throw new Error("useContacts must be used within a ContactProvider");
  }
  return context;
};

// Contact requests that wait for an answer
export const ContactProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { socket, isConnected } = useSocket();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const openChatUserIdRef = useRef<string>();
  openChatUserIdRef.current =
    location.pathname === "/chat" ? location.state?.chatUser?.id : undefined;
  const [requests, setRequests] = useState(NO_REQUESTS);
  const [hasFailed, setHasFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [version, setVersion] = useState(0);
  // Only the answer to the newest request counts
  const lastRequestRef = useRef(0);

  const reload = async () => {
    const request = ++lastRequestRef.current;
    try {
      const loaded = await contactService.getRequests();
      if (request !== lastRequestRef.current) return;
      setRequests(loaded);
      setHasFailed(false);
    } catch (error) {
      if (request !== lastRequestRef.current) return;
      console.error("Error loading contact requests:", error);
      setHasFailed(true);
    }
  };

  useEffect(() => {
    if (!socket) {
      // Signed out: the next person to sign in has their own requests
      lastRequestRef.current += 1;
      setRequests(NO_REQUESTS);
      setHasFailed(false);
      return;
    }
    const handleChanged = ({ news, user }: ContactsChanged) => {
      reload();
      // Otherwise the server sent a notification
      if (!news || !user || document.visibilityState !== "visible") return;
      // The chat itself also shows this
      if (user.id === openChatUserIdRef.current) return;
      const [description, label, url] =
        news === "request"
          ? ["Wants to add you as a contact", "View", "/dashboard"]
          : [
              "Accepted your contact request",
              "Message",
              `/chat?user=${user.id}`,
            ];
      toast({
        title: user.username,
        description,
        duration: 5000,
        // Leaving the call page would hang up
        action:
          window.location.pathname === "/call" ? undefined : (
            <ToastAction altText={label} onClick={() => navigate(url)}>
              {label}
            </ToastAction>
          ),
      });
    };
    socket.on("contacts-changed", handleChanged);
    socket.on("blocks-changed", reload);
    socket.on("user-updated", reload);
    return () => {
      socket.off("contacts-changed", handleChanged);
      socket.off("blocks-changed", reload);
      socket.off("user-updated", reload);
    };
  }, [socket, navigate, toast]);

  // Also after reconnecting, as changes may have been missed
  useEffect(() => {
    if (authService.isAuthenticated()) reload();
  }, [isConnected]);

  const save = async (request: Promise<unknown>, failure: string) => {
    setIsSaving(true);
    try {
      await request;
    } catch (error) {
      console.error("Error changing a contact request:", error);
      toast({
        title: failure,
        description: describeError(error),
        variant: "destructive",
      });
    } finally {
      // After a failure too: without an answer the change may have been saved
      await reload();
      setIsSaving(false);
      setVersion((prev) => prev + 1);
    }
  };

  const value: ContactContextType = {
    ...requests,
    hasFailed,
    reload,
    isSaving,
    version,
    add: ({ id }) => save(contactService.add(id), "Request not sent"),
    accept: ({ id }) => save(contactService.accept(id), "Request not accepted"),
    decline: ({ id }) =>
      save(contactService.decline(id), "Request not declined"),
    withdraw: ({ id }) =>
      save(contactService.withdraw(id), "Request not taken back"),
    remove: ({ id, username }) =>
      save(contactService.remove(id), `${username} was not removed`),
  };

  return (
    <ContactContext.Provider value={value}>{children}</ContactContext.Provider>
  );
};
