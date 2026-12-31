import { fetch } from "@tauri-apps/plugin-http";
import WebSocket from "@tauri-apps/plugin-websocket";
import type { SignalConfig } from "./store";
import type {
  AccountCheckResult,
  Chat,
  ListenerStatus,
} from "./types";
import { bytesToBase64 } from "./utils";

export interface SignalAccountInfo {
  number?: string | null;
  aci?: string | null;
}

export interface SignalDevice {
  id: number;
  name: string;
  last_seen_timestamp: number;
  creation_timestamp: number;
}

export interface SignalGroup {
  id: string;
  internal_id: string;
  name?: string;
  description?: string;
  member?: boolean;
  members: string[];
  invite_link?: string;
  blocked?: boolean;
  pending_invites?: string[];
  pending_requests?: string[];
  admins?: string[];
}

interface RawSendResponse {
  timestamp?: string | number;
  errors?: unknown;
}

export interface SignalSendResponse {
  timestamp?: number;
  error?: string;
}

export interface ReceiveConnection {
  url: string;
  token: string;
}

export type ReceiptType = "read" | "viewed";

const API_ENDPOINTS = {
  ACCOUNTS: "/v1/accounts",
  ACCOUNT_USERNAME: "/v1/accounts/",
  REGISTER: "/v1/register/",
  RECEIVE: "/v1/receive/",
  SEND: "/v2/send",
  GROUPS: "/v1/groups/",
  RECEIPTS: "/v1/receipts/",
  PROFILES: "/v1/profiles/",
  CONTACTS: "/v1/contacts/",
  DEVICES: "/v1/devices/",
  QRCODE_LINK: "/v1/qrcodelink",
  HEALTH: "/v1/health",
} as const;

export type ApiStatus = "online" | "offline" | "unauthorized" | "invalid";

const API_REQUEST_TIMEOUT_MS = 30_000;
const HEALTH_REQUEST_TIMEOUT_MS = 10_000;
const API_BODY_READ_TIMEOUT_MS = 30_000;
const MAX_ERROR_BODY_BYTES = 1024 * 1024;
const MAX_JSON_RESPONSE_BYTES = 100 * 1024 * 1024;
const MAX_GENERIC_BINARY_BYTES = 100 * 1024 * 1024;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs = API_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("Signal API request timed out.");
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

async function readWithTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(new Error("Signal API response timed out.")),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

async function readResponseBytes(
  response: Response,
  maxBytes: number,
  timeoutMs = API_BODY_READ_TIMEOUT_MS,
): Promise<Uint8Array> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    if (response.body) void response.body.cancel().catch(() => {});
    throw new Error("Signal API response is too large.");
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = await readWithTimeout(response.arrayBuffer(), timeoutMs);
    if (buffer.byteLength > maxBytes) {
      throw new Error("Signal API response is too large.");
    }
    return new Uint8Array(buffer);
  }

  const deadline = Date.now() + timeoutMs;
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error("Signal API response timed out.");
      }
      const result = await readWithTimeout(reader.read(), remaining);
      if (result.done) break;
      const value = result.value;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        throw new Error("Signal API response is too large.");
      }
      chunks.push(value);
    }
  } catch (error) {
    try {
      await reader.cancel();
    } catch {
      // ignore cancellation errors
    }
    throw error;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // reader may already be released
    }
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function readResponseText(
  response: Response,
  maxBytes: number,
  timeoutMs = API_BODY_READ_TIMEOUT_MS,
): Promise<string> {
  const bytes = await readResponseBytes(response, maxBytes, timeoutMs);
  return new TextDecoder().decode(bytes);
}

function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/%2B/gi, "+");
}

function parseSendResponses(body: string): SignalSendResponse[] {
  if (!body.trim()) return [];
  try {
    const parsed = JSON.parse(body) as RawSendResponse | RawSendResponse[];
    const items = Array.isArray(parsed) ? parsed : [parsed];
    return items.map((item) => {
      const rawTimestamp = item?.timestamp;
      const timestamp =
        typeof rawTimestamp === "number"
          ? rawTimestamp
          : typeof rawTimestamp === "string" && rawTimestamp.trim()
            ? Number(rawTimestamp)
            : undefined;
      const error =
        item?.errors === undefined || item?.errors === null
          ? undefined
          : typeof item.errors === "string"
            ? item.errors
            : JSON.stringify(item.errors);
      return {
        timestamp:
          timestamp !== undefined && Number.isFinite(timestamp)
            ? timestamp
            : undefined,
        error,
      };
    });
  } catch {
    return [];
  }
}

function parseErrorBody(body: string): string {
  if (!body) return "";
  try {
    const value = JSON.parse(body) as { error?: unknown; message?: unknown };
    if (typeof value.error === "string") return value.error;
    if (typeof value.message === "string") return value.message;
  } catch {
    // fall through to plain text
  }
  return body.trim().slice(0, 500);
}

export interface SignalContact {
  number?: string | null;
  uuid?: string | null;
  name?: string | null;
  profile_name?: string | null;
  given_name?: string | null;
  username?: string | null;
  profile?: {
    given_name?: string | null;
    family_name?: string | null;
    about?: string | null;
  } | null;
}

export interface SignalUsernameResponse {
  username: string;
  usernameLink: string;
}

export class SignalApiClient {
  constructor(public readonly config: SignalConfig) {}

  private endpoint(basePath: string, ...segments: string[]): string {
    const base = this.config.apiUrl.replace(/\/+$/, "");
    const suffix = segments.map(encodeSegment).join("/");
    return `${base}${basePath}${suffix}`;
  }

  private headers(withJson = false): Record<string, string> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.config.token}`,
      Accept: "application/json",
    };
    if (withJson) headers["Content-Type"] = "application/json";
    return headers;
  }

  private async request(
    input: string,
    init: RequestInit = {},
    timeoutMs = API_REQUEST_TIMEOUT_MS,
  ): Promise<Response> {
    const response = await fetchWithTimeout(input, init, timeoutMs);
    if (!response.ok) {
      let message = "";
      try {
        message = parseErrorBody(
          await readResponseText(response, MAX_ERROR_BODY_BYTES),
        );
      } catch {
        // ignore body read errors
      }
      throw new Error(
        message
          ? `Signal API request failed (${response.status}): ${message}`
          : `Signal API request failed with status ${response.status}`,
      );
    }
    return response;
  }

  private async getJson<T>(url: string): Promise<T> {
    const response = await this.request(url, {
      method: "GET",
      headers: this.headers(),
    });
    return JSON.parse(
      await readResponseText(response, MAX_JSON_RESPONSE_BYTES),
    ) as T;
  }

  private async postJson(url: string, body: unknown): Promise<Response> {
    return this.request(url, {
      method: "POST",
      headers: this.headers(true),
      body: JSON.stringify(body),
    });
  }

  private async putJson(url: string, body: unknown): Promise<Response> {
    return this.request(url, {
      method: "PUT",
      headers: this.headers(true),
      body: JSON.stringify(body),
    });
  }

  private async deleteRequest(url: string): Promise<Response> {
    return this.request(url, {
      method: "DELETE",
      headers: this.headers(),
    });
  }

  async checkStatus(): Promise<ApiStatus> {
    try {
      const response = await fetchWithTimeout(
        this.endpoint(API_ENDPOINTS.HEALTH),
        {
          method: "GET",
          headers: this.headers(),
        },
        HEALTH_REQUEST_TIMEOUT_MS,
      );
      if (response.body) void response.body.cancel().catch(() => {});
      if (response.ok) return "online";
      if (response.status === 401 || response.status === 403) {
        return "unauthorized";
      }
      if (response.status >= 400 && response.status < 500) return "invalid";
      return "offline";
    } catch {
      return "offline";
    }
  }

  async listAccounts(): Promise<SignalAccountInfo[]> {
    const accounts = await this.getJson<SignalAccountInfo[]>(
      this.endpoint(API_ENDPOINTS.ACCOUNTS),
    );
    return Array.isArray(accounts) ? accounts : [];
  }

  async checkRegisteredNumber(number: string): Promise<AccountCheckResult> {
    const accounts = await this.listAccounts();
    const wanted = number.trim();
    const found = accounts.find(
      (account) =>
        (account.number ?? "") === wanted || (account.aci ?? "") === wanted,
    );
    if (found) {
      return {
        exists: true,
        number: found.number?.trim() ? found.number : wanted,
        aci: found.aci ?? null,
      };
    }
    return { exists: false, number: wanted, aci: null };
  }

  async registerNumber(
    number: string,
    captcha?: string,
    useVoice = false,
  ): Promise<void> {
    const body: Record<string, unknown> = { use_voice: useVoice };
    if (captcha?.trim()) body.captcha = captcha.trim();
    await this.postJson(this.endpoint(API_ENDPOINTS.REGISTER, number), body);
  }

  async verifyNumber(
    number: string,
    code: string,
    pin?: string,
  ): Promise<void> {
    const body: Record<string, unknown> = {};
    if (pin?.trim()) body.pin = pin.trim();
    await this.postJson(
      this.endpoint(API_ENDPOINTS.REGISTER, number, "verify", code),
      body,
    );
  }

  async sendMessage(
    accountNumber: string,
    chat: Chat,
    message: string,
  ): Promise<SignalSendResponse[]> {
    const response = await this.postJson(this.endpoint(API_ENDPOINTS.SEND), {
      message,
      number: accountNumber,
      recipients: [chat.identifier],
    });
    return parseSendResponses(
      await readResponseText(response, MAX_JSON_RESPONSE_BYTES),
    );
  }

  async getSignalGroups(accountNumber: string): Promise<SignalGroup[]> {
    const groups = await this.getJson<SignalGroup[]>(
      this.endpoint(API_ENDPOINTS.GROUPS, accountNumber),
    );
    return Array.isArray(groups) ? groups : [];
  }

  async fetchQrCodeLink(deviceName: string): Promise<Blob> {
    const url = `${this.endpoint(API_ENDPOINTS.QRCODE_LINK)}?device_name=${encodeURIComponent(deviceName)}`;
    const response = await this.request(url, {
      method: "GET",
      headers: this.headers(),
    });
    const bytes = await readResponseBytes(response, MAX_GENERIC_BINARY_BYTES);
    const mime =
      response.headers.get("content-type")?.split(";")[0]?.trim() ||
      "image/png";
    return new Blob(
      [
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer,
      ],
      { type: mime },
    );
  }

  async setUsername(
    accountNumber: string,
    username: string,
  ): Promise<SignalUsernameResponse> {
    const response = await this.postJson(
      this.endpoint(API_ENDPOINTS.ACCOUNT_USERNAME, accountNumber, "username"),
      { username },
    );
    const result = JSON.parse(
      await readResponseText(response, MAX_JSON_RESPONSE_BYTES),
    ) as {
      username?: string;
      username_link?: string;
    };
    return {
      username: result.username || username.trim(),
      usernameLink: result.username_link || "",
    };
  }

  async deleteUsername(accountNumber: string): Promise<void> {
    await this.deleteRequest(
      this.endpoint(API_ENDPOINTS.ACCOUNT_USERNAME, accountNumber, "username"),
    );
  }

  async updateProfile(
    accountNumber: string,
    name: string,
    about: string,
  ): Promise<void> {
    await this.putJson(
      this.endpoint(API_ENDPOINTS.PROFILES, accountNumber),
      { name, about },
    );
  }

  async updateContactExpiration(
    accountNumber: string,
    recipient: string,
    seconds: number,
  ): Promise<void> {
    await this.putJson(this.endpoint(API_ENDPOINTS.CONTACTS, accountNumber), {
      recipient,
      expiration_in_seconds: seconds,
    });
  }

  async updateGroupExpiration(
    accountNumber: string,
    groupId: string,
    seconds: number,
  ): Promise<void> {
    await this.putJson(
      this.endpoint(API_ENDPOINTS.GROUPS, accountNumber, groupId),
      { expiration_time: seconds },
    );
  }

  async getProfileAvatar(
    accountNumber: string,
    contactUuid: string,
  ): Promise<string | null> {
    const response = await this.request(
      this.endpoint(
        API_ENDPOINTS.CONTACTS,
        accountNumber,
        contactUuid,
        "avatar",
      ),
      {
        method: "GET",
        headers: this.headers(),
      },
    );
    const mime =
      response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ||
      "image/jpeg";
    if (!/^image\/(?:png|jpe?g|webp|gif)$/.test(mime)) {
      if (response.body) void response.body.cancel().catch(() => {});
      return null;
    }
    const bytes = await readResponseBytes(response, MAX_AVATAR_BYTES);
    if (bytes.byteLength === 0) return null;
    return `data:${mime};base64,${bytesToBase64(bytes)}`;
  }

  async getContacts(accountNumber: string): Promise<SignalContact[]> {
    const contacts = await this.getJson<SignalContact[]>(
      this.endpoint(API_ENDPOINTS.CONTACTS, accountNumber),
    );
    return Array.isArray(contacts) ? contacts : [];
  }

  async listDevices(accountNumber: string): Promise<SignalDevice[]> {
    const devices = await this.getJson<SignalDevice[]>(
      this.endpoint(API_ENDPOINTS.DEVICES, accountNumber),
    );
    return Array.isArray(devices) ? devices : [];
  }

  async addDevice(accountNumber: string, uri: string): Promise<void> {
    await this.postJson(this.endpoint(API_ENDPOINTS.DEVICES, accountNumber), {
      uri,
    });
  }

  async sendReceipt(
    accountNumber: string,
    recipient: string,
    receiptType: ReceiptType,
    timestamp: number,
  ): Promise<void> {
    await this.postJson(this.endpoint(API_ENDPOINTS.RECEIPTS, accountNumber), {
      recipient,
      receipt_type: receiptType,
      timestamp,
    });
  }

  getReceiveConnection(accountNumber: string): ReceiveConnection {
    const httpUrl = this.endpoint(API_ENDPOINTS.RECEIVE, accountNumber);
    let wsUrl: string;
    if (httpUrl.startsWith("https://"))
      wsUrl = `wss://${httpUrl.slice("https://".length)}`;
    else if (httpUrl.startsWith("http://"))
      wsUrl = `ws://${httpUrl.slice("http://".length)}`;
    else throw new Error("Signal API URL must use http:// or https://");
    return { url: wsUrl, token: this.config.token };
  }
}

export function signalAccountIdentifier(account: SignalAccountInfo): string {
  return (account.number ?? "").trim() || (account.aci ?? "").trim();
}

export function contactDisplayName(contact: SignalContact): string | null {
  const profile = contact.profile;
  const fullName = [profile?.given_name, profile?.family_name]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");
  return (
    (contact.profile_name ?? "").trim() ||
    fullName ||
    (contact.given_name ?? "").trim() ||
    (contact.name ?? "").trim() ||
    null
  );
}

export interface ReceiveCallbacks {
  onEnvelope: (
    accountNumber: string,
    envelope: Record<string, unknown>,
  ) => void;
  onStatus: (status: ListenerStatus) => void;
}

function parseEnvelopeFrame(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const envelope = (value as { envelope?: unknown }).envelope;
  if (
    typeof envelope !== "object" ||
    envelope === null ||
    Array.isArray(envelope)
  ) {
    return null;
  }
  return envelope as Record<string, unknown>;
}

export function receiveMessages(
  config: SignalConfig,
  accountNumber: string,
  callbacks: ReceiveCallbacks,
): () => void {
  const client = new SignalApiClient(config);
  let disposed = false;
  let attempts = 0;
  let timer: number | undefined;
  let socket: { ws: WebSocket; removeListener: () => void } | null = null;

  const setStatus = (status: ListenerStatus["status"], error?: string) => {
    callbacks.onStatus({ accountNumber, status, error });
  };

  const clearTimer = () => {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
    }
  };

  const closeSocket = () => {
    if (!socket) return;
    socket.removeListener();
    void socket.ws.disconnect().catch(() => {});
    socket = null;
  };

  const scheduleReconnect = () => {
    if (disposed || timer !== undefined) return;
    const delay = Math.min(1000 * 2 ** attempts, 30_000);
    attempts += 1;
    timer = window.setTimeout(() => {
      timer = undefined;
      if (!disposed && !socket) void connect();
    }, delay);
  };

  const handleClosed = () => {
    if (disposed) return;
    closeSocket();
    setStatus("disconnected");
    scheduleReconnect();
  };

  const handleText = (text: string) => {
    let frame: unknown;
    try {
      frame = JSON.parse(text) as unknown;
    } catch {
      return;
    }
    const envelope = parseEnvelopeFrame(frame);
    if (!envelope) return;
    callbacks.onEnvelope(accountNumber, envelope);
  };

  const connect = async (): Promise<void> => {
    if (disposed) return;
    setStatus("connecting");
    try {
      const { url, token } = client.getReceiveConnection(accountNumber);
      const ws = await WebSocket.connect(url, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (disposed) {
        await ws.disconnect().catch(() => {});
        return;
      }

      const removeListener = ws.addListener((message) => {
        const event = message as unknown;
        if (typeof event === "string") {
          if (disposed) return;
          closeSocket();
          setStatus("error", "Signal WebSocket connection error.");
          scheduleReconnect();
          return;
        }
        if (!event || typeof event !== "object") return;
        const { type, data } = event as { type?: unknown; data?: unknown };
        if (type === "Text" && typeof data === "string") {
          handleText(data);
        } else if (type === "Binary" && Array.isArray(data)) {
          handleText(
            new TextDecoder().decode(new Uint8Array(data as number[])),
          );
        } else if (type === "Ping" && Array.isArray(data)) {
          void ws
            .send({ type: "Pong", data: data as number[] })
            .catch(() => {});
        } else if (type === "Close") {
          handleClosed();
        }
      });

      socket = { ws, removeListener };
      attempts = 0;
      setStatus("connected");
    } catch (error) {
      if (disposed) return;
      setStatus(
        "error",
        error instanceof Error ? error.message : String(error),
      );
      scheduleReconnect();
    }
  };

  void connect();

  return () => {
    disposed = true;
    clearTimer();
    closeSocket();
    setStatus("disconnected");
  };
}
