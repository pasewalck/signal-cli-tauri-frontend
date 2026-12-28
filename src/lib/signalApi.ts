import { fetch } from "@tauri-apps/plugin-http";
import WebSocket from "@tauri-apps/plugin-websocket";
import type { SignalConfig } from "./store";
import type {
  AccountCheckResult,
  Chat,
  ListenerStatus,
} from "./types";
import { arrayBufferToBase64 } from "./utils";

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
  ATTACHMENTS: "/v1/attachments/",
  QRCODE_LINK: "/v1/qrcodelink",
  HEALTH: "/v1/health",
} as const;

export type ApiStatus = "online" | "offline" | "unauthorized" | "invalid";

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

export interface SignalProfile {
  name: string | null;
  about: string | null;
  username: string | null;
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
  ): Promise<Response> {
    const response = await fetch(input, init);
    if (!response.ok) {
      let message = "";
      try {
        message = parseErrorBody(await response.text());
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
    return (await response.json()) as T;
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
      const response = await fetch(this.endpoint(API_ENDPOINTS.HEALTH), {
        method: "GET",
        headers: this.headers(),
      });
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
    return parseSendResponses(await response.text());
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
    return response.blob();
  }

  async setUsername(
    accountNumber: string,
    username: string,
  ): Promise<SignalUsernameResponse> {
    const response = await this.postJson(
      this.endpoint(API_ENDPOINTS.ACCOUNT_USERNAME, accountNumber, "username"),
      { username },
    );
    const result = (await response.json()) as {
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
    const mime = response.headers.get("content-type") || "image/jpeg";
    const base64 = arrayBufferToBase64(await response.arrayBuffer());
    return `data:${mime};base64,${base64}`;
  }

  async getContacts(accountNumber: string): Promise<SignalContact[]> {
    const contacts = await this.getJson<SignalContact[]>(
      this.endpoint(API_ENDPOINTS.CONTACTS, accountNumber),
    );
    return Array.isArray(contacts) ? contacts : [];
  }

  async fetchProfile(accountNumber: string): Promise<SignalProfile> {
    const contact = await this.getJson<SignalContact>(
      this.endpoint(API_ENDPOINTS.CONTACTS, accountNumber, accountNumber),
    );
    const profile = contact.profile;
    const name = contactDisplayName(contact) ?? "";
    const about = (profile?.about ?? "").trim();
    const username = (contact.username ?? "").trim();
    return {
      name: name || null,
      about: about || null,
      username: username || null,
    };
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

  async downloadAttachment(attachmentId: string): Promise<Blob> {
    const response = await this.request(
      this.endpoint(API_ENDPOINTS.ATTACHMENTS, attachmentId),
      {
        method: "GET",
        headers: this.headers(),
      },
    );
    return response.blob();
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
  onFrame: (accountNumber: string, frame: unknown) => void;
  onStatus: (status: ListenerStatus) => void;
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
    } catch (error) {
      console.error(
        "Could not parse Signal WebSocket frame",
        error,
        text.slice(0, 300),
      );
      return;
    }
    callbacks.onFrame(accountNumber, frame);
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

        console.log(message)

        const event = message as unknown;
        if (typeof event === "string") {
          if (disposed) return;
          console.error("Signal WebSocket error:", event);
          closeSocket();
          setStatus("error", event);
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
