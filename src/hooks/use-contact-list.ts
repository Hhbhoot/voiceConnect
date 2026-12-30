import { useEffect, useState } from "react";
import { authService, type User } from "@/services/auth";

// The contacts of the user by name, to choose from
export const useContactList = () => {
  const [contacts, setContacts] = useState<User[]>(); // Not loaded yet
  const [hasFailed, setHasFailed] = useState(false);

  const load = async () => {
    setHasFailed(false);
    try {
      const people = await authService.getUsers();
      setContacts(people.sort((a, b) => a.username.localeCompare(b.username)));
    } catch (failure) {
      console.error("Error loading contacts:", failure);
      setHasFailed(true);
    }
  };
  useEffect(() => {
    load();
  }, []);

  return { contacts, hasFailed, load };
};
