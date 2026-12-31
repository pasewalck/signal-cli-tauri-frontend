import { load } from "@tauri-apps/plugin-store";
import { lazySingleton } from "./lazy";
import { CONFIG_REQUIRED_MESSAGE } from "./utils";

const STORE_FILE = "settings.json";
const KEY_API_URL = "signalApiUrl";
const KEY_API_TOKEN = "signalApiToken";

const getStore = lazySingleton(() =>
  load(STORE_FILE, { autoSave: true }),
);

export interface SignalConfig {
  apiUrl: string;
  token: string;
}

export function normalizeApiUrl(input: string): string {
  const value = input.trim().replace(/\/+$/, "");
  if (!value) throw new Error("Signal API URL is required.");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Signal API URL is not a valid URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Signal API URL must use http:// or https://.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Signal API URL must not include credentials.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error(
      "Signal API URL must not include a query string or fragment.",
    );
  }
  return value;
}

export function requireSignalConfig(
  config: SignalConfig | null,
): SignalConfig {
  if (!config) throw new Error(CONFIG_REQUIRED_MESSAGE);
  return config;
}

export async function loadSignalConfig(): Promise<SignalConfig | null> {
  const store = await getStore();
  const apiUrl = await store.get<string>(KEY_API_URL);
  const token = await store.get<string>(KEY_API_TOKEN);
  if (!apiUrl?.trim() || !token?.trim()) return null;
  return { apiUrl: normalizeApiUrl(apiUrl), token: token.trim() };
}

export async function saveSignalConfig(
  apiUrl: string,
  token?: string,
): Promise<SignalConfig> {
  const normalizedUrl = normalizeApiUrl(apiUrl);
  const existing = await loadSignalConfig();
  const enteredToken = token?.trim() || "";
  const sameUrl = existing !== null && existing.apiUrl === normalizedUrl;
  const finalToken = enteredToken || (sameUrl ? existing.token : "");
  if (!finalToken) {
    throw new Error(
      sameUrl
        ? "Signal API token is required."
        : "Signal API token is required when changing the API URL.",
    );
  }

  const store = await getStore();
  await store.set(KEY_API_URL, normalizedUrl);
  await store.set(KEY_API_TOKEN, finalToken);
  await store.save();
  return { apiUrl: normalizedUrl, token: finalToken };
}
