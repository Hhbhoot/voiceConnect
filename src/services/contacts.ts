import { API_CONFIG } from "@/config/env";
import { authFetch } from "./auth";

export interface Person {
  id: string;
  username: string;
  avatar: string;
}

// "outgoing": the signed-in user asked, "incoming": the other person did
export type Relation = "none" | "outgoing" | "incoming" | "contact";

export interface FoundPerson extends Person {
  relation: Relation;
}

export interface ContactRequests {
  incoming: Person[];
  outgoing: Person[];
}

const request = async (path: string, init?: RequestInit) => {
  const response = await authFetch(
    `${API_CONFIG.BASE_URL}/contacts/${path}`,
    init,
  );
  // Not JSON if the server does not know this address yet
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error);
  return data;
};

export const contactService = {
  getRequests: (): Promise<ContactRequests> => request("requests"),
  search: (query: string, signal: AbortSignal): Promise<FoundPerson[]> =>
    request(`search?q=${encodeURIComponent(query)}`, { signal }),
  // Null if this account is gone, or if the user has nothing to do with them
  getPerson: async (id: string): Promise<FoundPerson | null> => {
    const response = await authFetch(`${API_CONFIG.BASE_URL}/contacts/${id}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Status ${response.status}`);
    return response.json();
  },
  add: (id: string) => request(id, { method: "PUT" }),
  accept: (id: string) => request(`${id}/accept`, { method: "POST" }),
  decline: (id: string) => request(`${id}/decline`, { method: "POST" }),
  // Ends being contacts, for both
  remove: (id: string) => request(`${id}/remove`, { method: "POST" }),
  // Takes back one's own request
  withdraw: (id: string) => request(id, { method: "DELETE" }),
};
