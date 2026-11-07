import { getToken, setToken, clearToken } from "@/lib/auth-token-store";

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface RegisterCredentials {
  username: string;
  email: string;
  password: string;
}

export interface AuthUser {
  id: string;
  username: string;
  role: string;
  name: string;
}

export interface AuthResponse {
  user: AuthUser;
}

type BackendUser = { id: string; username: string; email: string; role: string };

function apiBaseUrl(): string {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!base) throw new Error("Thiếu biến môi trường NEXT_PUBLIC_API_BASE_URL.");
  return base.replace(/\/$/, "");
}

// Backend doesn't have a display-name field — the rest of the app has
// always used the username for it (see the old backend-session.ts).
function toAuthUser(user: BackendUser): AuthUser {
  return { id: user.id, username: user.username, role: user.role, name: user.username };
}

async function parseJsonSafely(response: Response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function authenticate(
  path: "auth/login" | "auth/register",
  credentials: LoginCredentials | RegisterCredentials,
): Promise<AuthResponse> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
  const json = await parseJsonSafely(response);
  if (!response.ok) {
    const message = Array.isArray(json?.message) ? json.message.join(" ") : json?.message;
    // Empty message (no backend-provided text) lets the caller fall back to
    // its own translated string instead of a hardcoded one here.
    throw new Error(message || "");
  }
  setToken(json.access_token);
  return { user: toAuthUser(json.user) };
}

export function login(credentials: LoginCredentials): Promise<AuthResponse> {
  return authenticate("auth/login", credentials);
}

export function register(credentials: RegisterCredentials): Promise<AuthResponse> {
  return authenticate("auth/register", credentials);
}

export async function logout(): Promise<void> {
  clearToken();
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const token = getToken();
  if (!token) return null;

  const response = await fetch(`${apiBaseUrl()}/api/v1/users/me`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    if (response.status === 401) clearToken();
    return null;
  }
  const json = await parseJsonSafely(response);
  return json ? toAuthUser(json) : null;
}
