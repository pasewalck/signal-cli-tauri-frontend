export type AccountKind = "primary" | "linked" | "unknown";
export type ChatType = "direct" | "group";
export type MessageDirection = "incoming" | "outgoing";
export type MessageType = "text" | "deleted" | "delete" | "reaction" | "system";
export type HistoryScope = "chat" | "account" | "all";

export interface Account {
  id: number;
  number: string;
  name: string | null;
  uuid: string | null;
  kind: AccountKind;
  about: string | null;
  username: string | null;
  unreadCount: number;
}

export interface Chat {
  id: number;
  accountId: number;
  identifier: string;
  chatType: ChatType;
  name: string | null;
  expirationTime: number | null;
  members: string[];
  removedFromGroup: boolean;
  lastMessageAt: number | null;
  unreadCount: number;
  updatedAt: number;
}

export interface Reaction {
  sender: string;
  emoji: string;
}

export interface Message {
  id: number;
  accountId: number;
  chatId: number;
  signalTimestamp: number;
  direction: MessageDirection;
  sender: string | null;
  body: string | null;
  messageType: MessageType;
  failed: boolean;
  attachmentsJson: string | null;
  isDelivered: boolean;
  isRead: boolean;
  reactions: Reaction[];
  expiresAt: number | null;
  rawJson?: string;
}

export interface Profile {
  id: number;
  accountId: number;
  identifier: string;
  number: string | null;
  uuid: string | null;
  name: string | null;
  profileName: string | null;
  about: string | null;
  avatar: string | null;
}

export interface AccountCheckResult {
  exists: boolean;
  number: string;
  aci: string | null;
}

export interface SendResult {
  recipient: string;
  timestamp: number;
  error: string | null;
}

export interface SendMessageOutput {
  results: SendResult[];
  messages: Message[];
}

export interface ListenerStatus {
  accountNumber: string;
  status: "disconnected" | "connecting" | "connected" | "error";
  error?: string;
}
