import { API_CONFIG } from "@/config/env";
import { authFetch } from "./auth";

export interface BlockedPerson {
  id: string;
  username: string;
  avatar: string;
}

const request = async (path = "", method = "GET") => {
  const response = await authFetch(`${API_CONFIG.BASE_URL}/blocks${path}`, {
    method,
  });
  // Not JSON if the server does not know this address yet
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error);
  return data;
};

export const blockService = {
  // The people the signed-in user blocked
  getBlocked: (): Promise<BlockedPerson[]> => request(),
  block: (userId: string) => request(`/${userId}`, "PUT"),
  unblock: (userId: string) => request(`/${userId}`, "DELETE"),
};
