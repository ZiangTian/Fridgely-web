// A small Dropbox client for keeping one file in Fridgely's folder in the user's Dropbox.
//
// Sign-in uses OAuth with PKCE, made for apps that run entirely in the browser: no app
// secret and no server. Dropbox shows the user a code to paste back, which works the
// same in a browser tab and in an app opened from the Home Screen. Access is "offline",
// so the device stays connected: short-lived access tokens are renewed quietly with a
// refresh token until the user disconnects.

/** Fridgely's Dropbox app. An app key is public by design; no secret is ever needed. */
export const DROPBOX_APP_KEY: string = import.meta.env.VITE_DROPBOX_APP_KEY || "73emx2h4b08hqyo";

const AUTH_KEY = "fridgely.dropbox";
/** A sign-in started but not finished, kept so it survives the page reloading meanwhile. */
const PENDING_KEY = "fridgely.dropbox.pending";
const PENDING_LIFETIME_MS = 10 * 60_000;
const API = "https://api.dropboxapi.com";
const CONTENT = "https://content.dropboxapi.com";

export interface DropboxAccount {
  name: string;
  email: string;
}

interface StoredAuth {
  refreshToken: string;
  accessToken: string | null;
  /** Milliseconds since 1970. */
  expiresAt: number;
  account: DropboxAccount | null;
}

interface PendingSignIn {
  verifier: string;
  url: string;
  createdAt: number;
}

/** `setup`: Fridgely's Dropbox app is missing a permission in the App Console. */
export type DropboxErrorKind = "offline" | "signedOut" | "badCode" | "conflict" | "setup" | "other";

export class DropboxError extends Error {
  constructor(
    readonly kind: DropboxErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export interface DropboxFile {
  text: string;
  rev: string;
}

type Fetch = typeof fetch;

export class DropboxClient {
  private auth: StoredAuth | null = null;

  constructor(
    private readonly storage: Storage | null,
    private readonly fetcher: Fetch = (input, init) => fetch(input, init),
  ) {
    const text = storage?.getItem(AUTH_KEY);
    if (text) {
      try {
        const raw = JSON.parse(text) as Partial<StoredAuth>;
        if (typeof raw.refreshToken === "string" && raw.refreshToken) {
          this.auth = {
            refreshToken: raw.refreshToken,
            accessToken: typeof raw.accessToken === "string" ? raw.accessToken : null,
            expiresAt: typeof raw.expiresAt === "number" ? raw.expiresAt : 0,
            account: raw.account && typeof raw.account.name === "string" ? { name: raw.account.name, email: String(raw.account.email ?? "") } : null,
          };
        }
      } catch {
        // Treat as signed out.
      }
    }
  }

  get connected(): boolean {
    return this.auth !== null;
  }

  get account(): DropboxAccount | null {
    return this.auth?.account ?? null;
  }

  // MARK: Signing in

  /**
   * The address of Dropbox's "Allow Fridgely?" page, prepared ahead so a tap can open it
   * straight away. Dropbox then shows a code for `finishSignIn`.
   */
  async prepareSignIn(): Promise<string> {
    // Reuse a recent one, so a code from a page opened earlier still matches.
    const existing = this.pendingSignIn;
    if (existing && Date.now() - existing.createdAt < PENDING_LIFETIME_MS) return existing.url;
    const verifier = randomVerifier();
    const challenge = await challengeFor(verifier);
    const params = new URLSearchParams({
      client_id: DROPBOX_APP_KEY,
      response_type: "code",
      token_access_type: "offline",
      code_challenge: challenge.value,
      code_challenge_method: challenge.method,
    });
    const url = `https://www.dropbox.com/oauth2/authorize?${params}`;
    this.pendingSignIn = { verifier, url, createdAt: Date.now() };
    return url;
  }

  private get pendingSignIn(): PendingSignIn | null {
    if (this.pending) return this.pending;
    try {
      const raw = JSON.parse(this.storage?.getItem(PENDING_KEY) ?? "null") as Partial<PendingSignIn> | null;
      if (raw && typeof raw.verifier === "string" && typeof raw.url === "string" && typeof raw.createdAt === "number") {
        this.pending = { verifier: raw.verifier, url: raw.url, createdAt: raw.createdAt };
      }
    } catch {
      // Start a new one.
    }
    return this.pending;
  }

  private set pendingSignIn(value: PendingSignIn | null) {
    this.pending = value;
    try {
      if (value) this.storage?.setItem(PENDING_KEY, JSON.stringify(value));
      else this.storage?.removeItem(PENDING_KEY);
    } catch {
      // Kept in memory only.
    }
  }

  private pending: PendingSignIn | null = null;

  /** Trades the code Dropbox showed for a lasting connection. */
  async finishSignIn(code: string): Promise<DropboxAccount | null> {
    const pending = this.pendingSignIn;
    if (!pending) throw new DropboxError("badCode", "Open Dropbox first to get a code.");
    const response = await this.send(`${API}/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams({
        code: code.trim(),
        grant_type: "authorization_code",
        code_verifier: pending.verifier,
        client_id: DROPBOX_APP_KEY,
      }),
    });
    if (response.status === 400 || response.status === 401) {
      throw new DropboxError("badCode", "That code didn't work. Codes work once and only for a few minutes, so get a new one.");
    }
    if (!response.ok) throw new DropboxError("other", `Dropbox didn't accept the sign-in (${response.status}).`);
    const body = (await response.json()) as { access_token: string; expires_in: number; refresh_token?: string };
    if (!body.refresh_token) throw new DropboxError("other", "Dropbox didn't allow a lasting connection.");
    this.pendingSignIn = null;
    this.auth = {
      refreshToken: body.refresh_token,
      accessToken: body.access_token,
      expiresAt: Date.now() + body.expires_in * 1000,
      account: null,
    };
    this.save();
    try {
      const account = await this.rpc<{ name: { display_name: string }; email: string }>("users/get_current_account", null);
      if (this.auth) this.auth.account = { name: account.name.display_name, email: account.email };
      this.save();
    } catch {
      // The name is only for display.
    }
    return this.account;
  }

  /** Forgets this device's connection and asks Dropbox to end it too. */
  async signOut(): Promise<void> {
    const token = this.auth?.accessToken;
    this.auth = null;
    this.save();
    if (!token) return;
    try {
      await this.send(`${API}/2/auth/token/revoke`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    } catch {
      // Signed out here regardless.
    }
  }

  // MARK: Files

  /** The file's current revision, or null if it isn't there. */
  async revision(path: string): Promise<string | null> {
    try {
      const metadata = await this.rpc<{ rev?: string }>("files/get_metadata", { path });
      return metadata.rev ?? null;
    } catch (error) {
      if (error instanceof NotFound) return null;
      throw error;
    }
  }

  /** The file and its revision, or null if it isn't there. */
  async download(path: string): Promise<DropboxFile | null> {
    const response = await this.authorized(`${CONTENT}/2/files/download`, {
      method: "POST",
      headers: { "Dropbox-API-Arg": headerArg({ path }) },
    });
    if (response.status === 409) {
      const summary = await errorSummary(response);
      if (summary.startsWith("path/not_found")) return null;
      throw new DropboxError("other", `Dropbox couldn't open the file (${summary}).`);
    }
    if (!response.ok) throw await failure(response);
    const text = await response.text();
    let rev = "";
    try {
      rev = (JSON.parse(response.headers.get("Dropbox-API-Result") ?? "{}") as { rev?: string }).rev ?? "";
    } catch {
      // Fall back to asking below.
    }
    if (!rev) rev = (await this.revision(path)) ?? "";
    return { text, rev };
  }

  /**
   * Saves the file. With a revision, only replaces exactly that revision: if another
   * device saved in between, this fails with a conflict and nothing is overwritten.
   * Without one, only creates the file if it doesn't exist yet.
   */
  async upload(path: string, text: string, rev: string | null): Promise<string> {
    const response = await this.authorized(`${CONTENT}/2/files/upload`, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "Dropbox-API-Arg": headerArg({
          path,
          mode: rev ? { ".tag": "update", update: rev } : { ".tag": "add" },
          autorename: false,
          mute: true,
          strict_conflict: true,
        }),
      },
      body: new Blob([text], { type: "application/octet-stream" }),
    });
    if (response.status === 409) {
      const summary = await errorSummary(response);
      if (summary.includes("conflict")) throw new DropboxError("conflict", "Another device saved first.");
      throw new DropboxError("other", `Dropbox couldn't save the file (${summary}).`);
    }
    if (!response.ok) throw await failure(response);
    return ((await response.json()) as { rev: string }).rev;
  }

  // MARK: Plumbing

  private async rpc<T>(endpoint: string, args: unknown): Promise<T> {
    const response = await this.authorized(`${API}/2/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    if (response.status === 409) {
      const summary = await errorSummary(response);
      if (summary.includes("not_found")) throw new NotFound();
      throw new DropboxError("other", `Dropbox said: ${summary}`);
    }
    if (!response.ok) throw await failure(response);
    return (await response.json()) as T;
  }

  /** Sends a request with a fresh access token, renewing it once if Dropbox turns it down. */
  private async authorized(url: string, init: RequestInit): Promise<Response> {
    const attempt = async (token: string) =>
      this.send(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } });
    let response = await attempt(await this.accessToken());
    if (response.status === 401) {
      if ((await errorSummary(response.clone())).startsWith("missing_scope")) throw new DropboxError("setup", PERMISSIONS_HELP);
      if (this.auth) this.auth.accessToken = null;
      response = await attempt(await this.accessToken());
    }
    if (response.status === 401) throw this.signedOut();
    return response;
  }

  private async accessToken(): Promise<string> {
    const auth = this.auth;
    if (!auth) throw new DropboxError("signedOut", "Not connected to Dropbox.");
    if (auth.accessToken && auth.expiresAt - Date.now() > 60_000) return auth.accessToken;
    const response = await this.send(`${API}/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: auth.refreshToken, client_id: DROPBOX_APP_KEY }),
    });
    if (response.status === 400 || response.status === 401) throw this.signedOut();
    if (!response.ok) throw await failure(response);
    const body = (await response.json()) as { access_token: string; expires_in: number };
    auth.accessToken = body.access_token;
    auth.expiresAt = Date.now() + body.expires_in * 1000;
    this.save();
    return auth.accessToken;
  }

  /** Dropbox ended the connection (revoked from its website, say). */
  private signedOut(): DropboxError {
    this.auth = null;
    this.save();
    return new DropboxError("signedOut", "Dropbox ended the connection. Connect again to keep syncing.");
  }

  private async send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetcher(url, init);
    } catch {
      throw new DropboxError("offline", "Couldn't reach Dropbox.");
    }
  }

  private save(): void {
    try {
      if (this.auth) this.storage?.setItem(AUTH_KEY, JSON.stringify(this.auth));
      else this.storage?.removeItem(AUTH_KEY);
    } catch {
      // Storage blocked: stay connected for this visit.
    }
  }
}

class NotFound extends Error {}

/** Dropbox reads arguments from a header, which must be plain ASCII. */
function headerArg(value: unknown): string {
  return JSON.stringify(value).replace(/[\u007f-￿]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

async function errorSummary(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error_summary?: string };
    return body.error_summary ?? "";
  } catch {
    return "";
  }
}

/** What to do when the Dropbox app lacks the permissions Fridgely needs. */
const PERMISSIONS_HELP =
  "Fridgely's Dropbox app needs more permissions. In the Dropbox App Console, open the app's Permissions tab, tick files.metadata.read, files.content.read and files.content.write, press Submit, then disconnect and connect again here.";

/**
 * Dropbox explains a refused request in plain text, for example that the app lacks a
 * permission ("...does not have the required scope 'files.metadata.read'..."). Passes that
 * on instead of a bare status code.
 */
async function failure(response: Response): Promise<DropboxError> {
  if (response.status === 429 || response.status >= 500) return new DropboxError("offline", "Dropbox is busy right now.");
  let text = "";
  try {
    text = (await response.text()).trim();
  } catch {
    // No explanation.
  }
  if (/required scope|missing_scope|not permitted to access this endpoint/i.test(text)) return new DropboxError("setup", PERMISSIONS_HELP);
  const detail = text.replace(/^Error in call to API function "[^"]*":\s*/, "").slice(0, 200);
  return new DropboxError("other", detail ? `Dropbox said: ${detail}` : `Dropbox answered ${response.status}.`);
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomVerifier(): string {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

/** SHA-256 of the verifier where the browser allows it (secure pages); plain otherwise. */
async function challengeFor(verifier: string): Promise<{ value: string; method: "S256" | "plain" }> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return { value: base64url(new Uint8Array(digest)), method: "S256" };
  }
  return { value: verifier, method: "plain" };
}
