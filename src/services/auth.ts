import { API_CONFIG } from "@/config/env";
import { setUnreadBadge } from "./badge";

const API_URL = API_CONFIG.BASE_URL;

export interface User {
  _id: string;
  id: string;
  username: string;
  avatar: string;
  isOnline: boolean;
  gender?: string;
  lastSeen?: string;
  totalCalls?: number;
  totalMessages?: number;
}

export interface AuthResponse {
  user: User;
  token: string;
}

export interface RegisterData {
  email: string;
  username: string;
  password: string;
  gender: string;
}

// The link from a "forgot password" email has expired or was already used
export class InvalidLinkError extends Error {}

// Signed up, but did not enter the code from the email yet
export class EmailNotConfirmedError extends Error {}

const post = async (path: string, body: unknown) => {
  const response = await fetch(`${API_URL}/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  // Not JSON if the hosting answers instead of our server
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (data.code === "INVALID_LINK") throw new InvalidLinkError(data.error);
    if (data.code === "EMAIL_NOT_CONFIRMED") {
      throw new EmailNotConfirmedError(data.error);
    }
    throw new Error(data.error);
  }
  return data;
};

// Sent on window when the signed-in user's name or photo changes
export const USER_CHANGED_EVENT = "voiceconnect-user-changed";

class AuthService {
  login(email: string, password: string): Promise<AuthResponse> {
    return this.startSession("login", { email, password });
  }

  // Null if the person first has to confirm their email address with a code
  async register(registerData: RegisterData): Promise<AuthResponse | null> {
    const answer = await post("register", registerData);
    return answer.needsConfirmation ? null : this.saveSession(answer);
  }

  confirmEmail(
    email: string,
    password: string,
    code: string,
  ): Promise<AuthResponse> {
    return this.startSession("confirm-email", { email, password, code });
  }

  resendCode(email: string, password: string): Promise<void> {
    return post("resend-code", { email, password });
  }

  // Emails a link, if there is an account with this address
  requestPasswordReset(email: string): Promise<void> {
    return post("forgot-password", { email });
  }

  resetPassword(token: string, password: string): Promise<AuthResponse> {
    return this.startSession("reset-password", { token, password });
  }

  private async startSession(
    path: string,
    body: unknown,
  ): Promise<AuthResponse> {
    return this.saveSession(await post(path, body));
  }

  private saveSession(session: AuthResponse): AuthResponse {
    localStorage.setItem("user", JSON.stringify(session.user));
    localStorage.setItem("token", session.token);
    return session;
  }

  // The server no longer accepts the login token
  endSession() {
    this.logout();
    window.location.assign("/");
  }

  logout() {
    setUnreadBadge(0);
    localStorage.removeItem("user");
    localStorage.removeItem("token");
  }

  getCurrentUser(): User | null {
    const userStr = localStorage.getItem("user");
    return userStr ? JSON.parse(userStr) : null;
  }

  updateCurrentUser(changes: Partial<User>) {
    const user = this.getCurrentUser();
    if (!user) return;
    localStorage.setItem("user", JSON.stringify({ ...user, ...changes }));
    window.dispatchEvent(new Event(USER_CHANGED_EVENT));
  }

  saveToken(token: string) {
    localStorage.setItem("token", token);
  }

  getToken(): string | null {
    return localStorage.getItem("token");
  }

  isAuthenticated(): boolean {
    return !!this.getToken();
  }

  async getUsers(): Promise<User[]> {
    const response = await authFetch(`${API_URL}/users`);
    if (!response.ok) {
      throw new Error("Failed to fetch users");
    }
    return response.json();
  }

  async getCallHistory(userId: string): Promise<any[]> {
    const response = await authFetch(`${API_URL}/calls/${userId}`);
    if (!response.ok) {
      throw new Error("Failed to fetch call history");
    }
    return response.json();
  }

  async clearCallHistory(): Promise<void> {
    const user = this.getCurrentUser();
    if (!user) throw new Error("No user logged in");

    const response = await authFetch(`${API_URL}/calls/${user.id}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      throw new Error("Failed to clear call history");
    }
  }
}

export const authService = new AuthService();

/**
 * fetch() for endpoints that require a login. Adds the auth token and, if the
 * server says it is missing or expired, logs out and returns to the login page.
 */
export async function authFetch(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${authService.getToken() ?? ""}`);

  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) authService.endSession();
  return response;
}
