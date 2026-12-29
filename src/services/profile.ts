import { API_CONFIG } from "@/config/env";
import { authFetch, authService, type User } from "./auth";
import { getDeviceId } from "./push";

export interface Profile extends User {
  email: string;
  readReceipts?: boolean; // Missing if the server is older than this app
}

const API_URL = `${API_CONFIG.BASE_URL}/users/me`;

// The server's error text, or a general one
const request = async (url: string, init?: RequestInit) => {
  const response = await authFetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Something went wrong. Please try again.");
  }
  return data;
};

// Saves a changed profile on this device too, for the rest of the app
const remember = (profile: Profile) => {
  authService.updateCurrentUser({
    username: profile.username,
    avatar: profile.avatar,
  });
  return profile;
};

export const profileService = {
  get: (): Promise<Profile> => request(API_URL).then(remember),

  update: (changes: {
    username?: string;
    readReceipts?: boolean;
  }): Promise<Profile> =>
    request(API_URL, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
    }).then(remember),

  setPhoto: (photo: Blob): Promise<Profile> => {
    const form = new FormData();
    form.append("avatar", photo, "photo.jpg");
    return request(`${API_URL}/avatar`, { method: "PUT", body: form }).then(
      remember,
    );
  },

  removePhoto: (): Promise<Profile> =>
    request(`${API_URL}/avatar`, { method: "DELETE" }).then(remember),

  deleteAccount: (password: string): Promise<void> =>
    request(`${API_URL}/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    }),

  // Signs out the other devices; this one gets a new login token
  changePassword: async (currentPassword: string, newPassword: string) => {
    const session = await request(
      `${API_CONFIG.BASE_URL}/auth/change-password`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          deviceId: getDeviceId(),
        }),
      },
    );
    authService.saveToken(session.token);
  },
};
