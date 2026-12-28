import type { Account, Chat, ListenerStatus, Message, Profile } from "./types";

export const CONFIG_REQUIRED_MESSAGE =
  "Configure the Signal API connection first.";

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return "Unknown error";
  }
}

export function formatTime(ms: number | null | undefined): string {
  if (!ms) return "";
  const date = new Date(ms);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

export function initials(value: string): string {
  const clean = value.replace(/^group\./, "").trim();
  if (!clean) return "?";
  const digits = clean.replace(/\D/g, "");
  if (digits.length >= 2 && /^[+\d\s()-]+$/.test(clean)) {
    return digits.slice(-2);
  }
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function accountDisplayName(account: Account): string {
  return account.name?.trim() || account.number;
}

export function profileKey(accountId: number, identifier: string): string {
  return `${accountId}:${identifier}`;
}

export function profileFor(
  profiles: Record<string, Profile>,
  accountId: number,
  identifier: string,
): Profile | undefined {
  return profiles[profileKey(accountId, identifier)];
}

export function profileAvatar(
  profiles: Record<string, Profile>,
  accountId: number,
  identifier: string,
): string | null {
  return profileFor(profiles, accountId, identifier)?.avatar ?? null;
}

export function chatAvatar(
  chat: Chat,
  profiles: Record<string, Profile>,
): string | null {
  return profileAvatar(profiles, chat.accountId, chat.identifier);
}

export function profileDisplayName(
  profiles: Record<string, Profile>,
  accountId: number,
  identifier: string,
): string {
  const profile = profileFor(profiles, accountId, identifier);
  return (
    profile?.name?.trim() || profile?.number?.trim() || identifier
  );
}

export function chatDisplayName(
  chat: Chat,
  profiles: Record<string, Profile>,
): string {
  if (chat.name?.trim()) return chat.name;
  const profile = profileFor(profiles, chat.accountId, chat.identifier);
  if (profile?.name?.trim()) return profile.name;
  if (profile?.number?.trim()) return profile.number;
  return chat.identifier;
}

export function statusDotClass(status: ListenerStatus["status"]): string {
  switch (status) {
    case "connected":
      return "bg-green-500";
    case "connecting":
      return "bg-amber-500";
    case "error":
      return "bg-red-500";
    default:
      return "bg-slate-400";
  }
}

export function messageDeliveryLabel(message: Message): string {
  if (message.direction !== "outgoing") return "";
  if (message.failed) return "Failed";
  if (message.isRead) return "Read";
  if (message.isDelivered) return "Delivered";
  return "Sent";
}

export function messageDeliveryClass(message: Message): string {
  if (message.direction !== "outgoing") return "";
  if (message.failed) return "font-semibold text-red-200";
  if (message.isRead) return "font-medium text-white";
  if (message.isDelivered) return "font-medium text-blue-100";
  return "text-blue-100";
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  return bytesToBase64(new Uint8Array(buffer));
}

export function base64Ascii(value: string): string {
  return bytesToBase64(new TextEncoder().encode(value));
}

export function normalizeGroupIdentifier(raw: string): string {
  const value = raw.trim();
  if (value.startsWith("group.")) return value;
  return `group.${base64Ascii(value)}`;
}

function pluralize(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export function formatDisappearingDuration(seconds: number): string {
  const units: Array<[string, number]> = [
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ];
  for (const [unit, size] of units) {
    if (seconds >= size && seconds % size === 0) {
      return pluralize(seconds / size, unit);
    }
  }
  return pluralize(seconds, "second");
}

export function disappearingTimeLabel(seconds: number | null): string {
  if (seconds === null) return "Disappearing messages: Unknown";
  if (seconds <= 0) return "Disappearing messages: Off";
  return `Disappearing messages: ${formatDisappearingDuration(seconds)}`;
}

export function disappearingTimeShortLabel(seconds: number | null): string {
  if (seconds === null) return "Unknown";
  if (seconds <= 0) return "Off";
  return formatDisappearingDuration(seconds);
}

export function disappearingUpdateMessage(seconds: number): string {
  if (seconds <= 0) return "Disappearing messages turned off";
  return `Disappearing messages set to ${formatDisappearingDuration(seconds)}`;
}
