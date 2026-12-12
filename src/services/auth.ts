import { API_CONFIG } from "@/config/env";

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

class AuthService {
  async login(email: string, password: string): Promise<AuthResponse> {
    const response = await fetch(`${API_URL}/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || "Login failed");
    }

    const data = await response.json();

    // Store user data in localStorage
    localStorage.setItem("user", JSON.stringify(data.user));
    localStorage.setItem("token", data.token);

    return data;
  }

  async register(registerData: RegisterData): Promise<AuthResponse> {
    const response = await fetch(`${API_URL}/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(registerData),
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || "Registration failed");
    }

    const data = await response.json();

    // Store user data in localStorage
    localStorage.setItem("user", JSON.stringify(data.user));
    localStorage.setItem("token", data.token);

    return data;
  }

  logout() {
    localStorage.removeItem("user");
    localStorage.removeItem("token");
  }

  getCurrentUser(): User | null {
    const userStr = localStorage.getItem("user");
    return userStr ? JSON.parse(userStr) : null;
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
  if (response.status === 401) {
    authService.logout();
    window.location.assign("/");
  }
  return response;
}
