import { API_CONFIG } from "@/config/env";
import { authFetch } from "./auth";

const request = async (path = "", method = "GET") => {
  const response = await authFetch(`${API_CONFIG.BASE_URL}/mutes${path}`, {
    method,
  });
  // Not JSON if the server does not know this address yet
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error);
  return data;
};

export const muteService = {
  // Ids of the people and groups the signed-in user muted
  getMuted: (): Promise<string[]> => request(),
  setMuted: (chatId: string, isMuted: boolean): Promise<unknown> =>
    request(`/${chatId}`, isMuted ? "PUT" : "DELETE"),
};
