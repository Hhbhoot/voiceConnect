import { API_CONFIG } from "@/config/env";
import { authFetch } from "./auth";

export interface Report {
  reason: string;
  details: string;
  includeMessages: boolean;
}

const TIMEOUT = 20000;

export const sendReport = async (userId: string, report: Report) => {
  const response = await authFetch(`${API_CONFIG.BASE_URL}/reports/${userId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(report),
    signal: AbortSignal.timeout(TIMEOUT),
  }).catch(() => {
    throw new TypeError("No answer"); // See describeError
  });
  if (response.ok) return;
  const data = await response.json().catch(() => null);
  throw new Error(data?.error);
};
