import Database from "@tauri-apps/plugin-sql";
import { lazySingleton } from "./lazy";
import type {
  Account,
  AccountKind,
  Chat,
  ChatType,
  HistoryScope,
  Message,
  MessageDirection,
  MessageType,
  Profile,
  Reaction,
} from "./types";

const DB_URL = "sqlite:signal-cli-hub.db";

const getDb = lazySingleton(async () => {
  const db = await Database.load(DB_URL);
  await db.execute("PRAGMA secure_delete = ON");
  return db;
});

async function selectOne<T>(
  sql: string,
  params?: unknown[],
): Promise<T | null> {
  const db = await getDb();
  const rows = await db.select<T[]>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

interface AccountRow {
  id: number;
  number: string;
  name: string | null;
  uuid: string | null;
  kind: AccountKind;
  about: string | null;
  username: string | null;
  unreadCount: number;
}

const ACCOUNT_COLUMNS =
  "id, number, name, uuid, kind, about, username, (SELECT COUNT(*) FROM messages m JOIN chats c ON c.id = m.chat_id WHERE c.account_id = accounts.id AND m.direction = 'incoming' AND m.is_read = 0 AND m.message_type <> 'system') AS unreadCount";

const LAST_MESSAGE_AT_SQL =
  "(SELECT MAX(m.signal_timestamp) FROM messages m WHERE m.chat_id = chats.id AND (m.expires_at IS NULL OR m.expires_at > CAST(strftime('%s', 'now') AS INTEGER) * 1000))";

const CHAT_COLUMNS = `id, account_id AS accountId, identifier, chat_type AS chatType, name, expiration_time AS expirationTime, members_json AS membersJson, removed_from_group AS removedFromGroup, updated_at AS updatedAt, ${LAST_MESSAGE_AT_SQL} AS lastMessageAt, (SELECT COUNT(*) FROM messages m WHERE m.chat_id = chats.id AND m.direction = 'incoming' AND m.is_read = 0 AND m.message_type <> 'system') AS unreadCount`;

interface ChatRow {
  id: number;
  accountId: number;
  identifier: string;
  chatType: ChatType;
  name: string | null;
  expirationTime: number | null;
  membersJson: string | null;
  removedFromGroup: number;
  updatedAt: number;
  lastMessageAt: number | null;
  unreadCount: number;
}

function parseChatMembers(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function mapChat(row: ChatRow): Chat {
  return {
    id: row.id,
    accountId: row.accountId,
    identifier: row.identifier,
    chatType: row.chatType,
    name: row.name,
    expirationTime: row.expirationTime,
    members: parseChatMembers(row.membersJson),
    removedFromGroup: row.removedFromGroup !== 0,
    lastMessageAt: row.lastMessageAt ?? null,
    unreadCount: Number(row.unreadCount) || 0,
    updatedAt: row.updatedAt,
  };
}

const MESSAGE_COLUMNS =
  "id, account_id AS accountId, chat_id AS chatId, signal_timestamp AS signalTimestamp, direction, sender, body, message_type AS messageType, failed, attachments_json AS attachmentsJson, is_delivered AS isDelivered, is_read AS isRead, reactions_json AS reactionsJson, expires_at AS expiresAt";

interface MessageRow {
  id: number;
  accountId: number;
  chatId: number;
  signalTimestamp: number;
  direction: MessageDirection;
  sender: string | null;
  body: string | null;
  messageType: MessageType;
  failed: number;
  attachmentsJson: string | null;
  isDelivered: number;
  isRead: number;
  reactionsJson: string;
  expiresAt: number | null;
}

function parseReactions(raw: string): Reaction[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      if (
        typeof item === "object" &&
        item !== null &&
        typeof (item as { sender?: unknown }).sender === "string" &&
        typeof (item as { emoji?: unknown }).emoji === "string"
      ) {
        const reaction = item as { sender: string; emoji: string };
        return [{ sender: reaction.sender, emoji: reaction.emoji }];
      }
      return [];
    });
  } catch {
    return [];
  }
}

function mapMessage(row: MessageRow): Message {
  return {
    id: row.id,
    accountId: row.accountId,
    chatId: row.chatId,
    signalTimestamp: row.signalTimestamp,
    direction: row.direction,
    sender: row.sender,
    body: row.body,
    messageType: row.messageType,
    failed: row.failed !== 0,
    attachmentsJson: row.attachmentsJson,
    isDelivered: row.isDelivered !== 0,
    isRead: row.isRead !== 0,
    reactions: parseReactions(row.reactionsJson),
    expiresAt: row.expiresAt,
  };
}

const PROFILE_COLUMNS =
  "id, account_id AS accountId, identifier, number, uuid, name, profile_name AS profileName, about, avatar";

function mapAccount(row: AccountRow): Account {
  return {
    ...row,
    unreadCount: Number(row.unreadCount) || 0,
  };
}

async function selectAccount(sql: string, params?: unknown[]) {
  const row = await selectOne<AccountRow>(sql, params);
  return row ? mapAccount(row) : null;
}

async function getAccountByNumber(number: string): Promise<Account | null> {
  return selectAccount(
    `SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE number = $1`,
    [number.trim()],
  );
}

async function requireAccount(
  accountId: number,
  message = "Account was not found.",
): Promise<Account> {
  const account = await getAccount(accountId);
  if (!account) throw new Error(message);
  return account;
}

async function getAccount(id: number): Promise<Account | null> {
  return selectAccount(`SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE id = $1`, [
    id,
  ]);
}

async function selectMessageById(id: number): Promise<Message | null> {
  const row = await selectOne<MessageRow>(
    `SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id = $1`,
    [id],
  );
  return row ? mapMessage(row) : null;
}

export async function listAccounts(): Promise<Account[]> {
  const db = await getDb();
  const rows = await db.select<AccountRow[]>(
    `SELECT ${ACCOUNT_COLUMNS} FROM accounts ORDER BY COALESCE(name, number) COLLATE NOCASE ASC`,
  );
  return rows.map(mapAccount);
}

export async function addAccount(
  number: string,
  name?: string,
  uuid?: string,
  kind: AccountKind = "unknown",
): Promise<Account> {
  const trimmed = number.trim();
  if (!trimmed) throw new Error("Account number is required.");
  const cleanName = name?.trim() || null;
  const cleanUuid = uuid?.trim() || null;
  const db = await getDb();
  await db.execute(
    `INSERT INTO accounts (number, name, uuid, kind)
 VALUES ($1, $2, $3, $4)
 ON CONFLICT(number) DO UPDATE SET
 name = COALESCE($2, accounts.name),
 uuid = COALESCE($3, accounts.uuid),
 kind = CASE WHEN $4 <> 'unknown' THEN $4 ELSE accounts.kind END`,
    [trimmed, cleanName, cleanUuid, kind],
  );
  const account = await getAccountByNumber(trimmed);
  if (!account) throw new Error("Account was not persisted.");
  return account;
}

export async function updateAccountProfile(
  accountId: number,
  name: string,
  about: string | null,
): Promise<Account> {
  const cleanName = name.trim();
  if (!cleanName) throw new Error("Profile name is required.");
  const cleanAbout = about?.trim() ? about.trim() : null;
  const db = await getDb();
  await db.execute("UPDATE accounts SET name = $1, about = $2 WHERE id = $3", [
    cleanName,
    cleanAbout,
    accountId,
  ]);
  return requireAccount(accountId);
}

export async function updateAccountUsername(
  accountId: number,
  username: string | null,
): Promise<Account> {
  const cleanUsername = username?.trim() ? username.trim() : null;
  const db = await getDb();
  await db.execute("UPDATE accounts SET username = $1 WHERE id = $2", [
    cleanUsername,
    accountId,
  ]);
  return requireAccount(accountId);
}

export async function setAccountKind(
  accountId: number,
  kind: AccountKind,
): Promise<Account> {
  const db = await getDb();
  await db.execute("UPDATE accounts SET kind = $1 WHERE id = $2", [
    kind,
    accountId,
  ]);
  return requireAccount(accountId);
}

export interface ListChatsOptions {
  search?: string;
  limit?: number;
  offset?: number;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[!%_]/g, "!$&");
}

export async function listChats(
  accountId?: number,
  options: ListChatsOptions = {},
): Promise<Chat[]> {
  const db = await getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (accountId !== undefined) {
    params.push(accountId);
    conditions.push(`chats.account_id = $${params.length}`);
  }

  const query = options.search?.trim().toLowerCase();
  if (query) {
    params.push(`%${escapeLikePattern(query)}%`);
    const placeholder = `$${params.length}`;
    conditions.push(`(
      LOWER(COALESCE(chats.name, '')) LIKE ${placeholder} ESCAPE '!'
      OR LOWER(chats.identifier) LIKE ${placeholder} ESCAPE '!'
      OR EXISTS (
        SELECT 1 FROM profiles p
        WHERE p.account_id = chats.account_id
          AND p.identifier = chats.identifier
          AND (
            LOWER(COALESCE(p.name, '')) LIKE ${placeholder} ESCAPE '!'
            OR LOWER(COALESCE(p.profile_name, '')) LIKE ${placeholder} ESCAPE '!'
            OR LOWER(COALESCE(p.number, '')) LIKE ${placeholder} ESCAPE '!'
          )
      )
      OR LOWER(COALESCE((
        SELECT m.body FROM messages m
        WHERE m.chat_id = chats.id
        ORDER BY m.signal_timestamp DESC, m.id DESC
        LIMIT 1
      ), '')) LIKE ${placeholder} ESCAPE '!'
    )`);
  }

  let sql = `SELECT ${CHAT_COLUMNS} FROM chats`;
  if (conditions.length > 0) sql += ` WHERE ${conditions.join(" AND ")}`;
  sql += ` ORDER BY lastMessageAt DESC NULLS LAST, COALESCE(name, identifier) COLLATE NOCASE ASC, id ASC`;

  const limit =
    options.limit === undefined
      ? null
      : Math.min(Math.max(Math.trunc(options.limit), 1), 500);
  const offset =
    options.offset === undefined
      ? 0
      : Math.max(0, Math.trunc(options.offset));

  if (limit !== null) {
    params.push(limit);
    sql += ` LIMIT $${params.length}`;
    if (offset > 0) {
      params.push(offset);
      sql += ` OFFSET $${params.length}`;
    }
  } else if (offset > 0) {
    sql += ` LIMIT -1 OFFSET ${offset}`;
  }

  const rows = await db.select<ChatRow[]>(sql, params);
  return rows.map(mapChat);
}

export async function getChat(id: number): Promise<Chat | null> {
  const row = await selectOne<ChatRow>(
    `SELECT ${CHAT_COLUMNS} FROM chats WHERE id = $1`,
    [id],
  );
  return row ? mapChat(row) : null;
}

export async function getChatByIdentifier(
  accountId: number,
  identifier: string,
): Promise<Chat | null> {
  const row = await selectOne<ChatRow>(
    `SELECT ${CHAT_COLUMNS} FROM chats WHERE account_id = $1 AND identifier = $2`,
    [accountId, identifier],
  );
  return row ? mapChat(row) : null;
}

export async function getChatMembers(chatId: number): Promise<string[] | null> {
  const row = await selectOne<{ membersJson: string | null }>(
    "SELECT members_json AS membersJson FROM chats WHERE id = $1",
    [chatId],
  );
  if (!row?.membersJson) return null;
  try {
    const value: unknown = JSON.parse(row.membersJson);
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : null;
  } catch {
    return null;
  }
}

export async function updateChatMembers(
  chatId: number,
  members: string[],
): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE chats SET members_json = $1 WHERE id = $2", [
    JSON.stringify(members),
    chatId,
  ]);
}

export async function setChatExpiration(
  chatId: number,
  seconds: number,
): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE chats SET expiration_time = $1 WHERE id = $2", [
    Math.max(0, Math.trunc(seconds)),
    chatId,
  ]);
}

export async function setChatRemovedFromGroup(
  chatId: number,
  removed: boolean,
): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE chats SET removed_from_group = $1 WHERE id = $2", [
    removed ? 1 : 0,
    chatId,
  ]);
}

export async function getOrCreateChat(
  accountId: number,
  identifier: string,
  chatType: ChatType,
  name?: string | null,
): Promise<Chat> {
  const ident = identifier.trim();
  if (!ident) throw new Error("Chat identifier is required.");
  const now = Date.now();
  const db = await getDb();
  await db.execute(
    `INSERT INTO chats (account_id, identifier, chat_type, name, updated_at)
 VALUES ($1, $2, $3, $4, $5)
 ON CONFLICT(account_id, identifier) DO UPDATE SET
 name = COALESCE($4, chats.name),
 updated_at = $5`,
    [accountId, ident, chatType, name?.trim() || null, now],
  );
  const row = await selectOne<ChatRow>(
    `SELECT ${CHAT_COLUMNS} FROM chats WHERE account_id = $1 AND identifier = $2`,
    [accountId, ident],
  );
  if (!row) throw new Error("Chat was not persisted.");
  return mapChat(row);
}

export interface NewMessage {
  accountId: number;
  chatId: number;
  signalTimestamp: number;
  direction: MessageDirection;
  sender?: string | null;
  body?: string | null;
  messageType: MessageType;
  failed?: boolean;
  attachmentsJson?: string | null;
  expiresAt?: number | null;
  isRead?: boolean;
}

export async function insertMessage(
  input: NewMessage,
): Promise<Message | null> {
  const db = await getDb();
  const expiresAt =
    input.messageType === "system" ? null : (input.expiresAt ?? null);
  const result = await db.execute(
    `INSERT OR IGNORE INTO messages (
 account_id, chat_id, signal_timestamp, direction, sender,
 body, message_type, failed, attachments_json, expires_at, is_read
 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      input.accountId,
      input.chatId,
      input.signalTimestamp,
      input.direction,
      input.sender ?? null,
      input.body ?? null,
      input.messageType,
      input.failed ? 1 : 0,
      input.attachmentsJson ?? null,
      expiresAt,
      input.isRead ? 1 : 0,
    ],
  );
  if (result.rowsAffected === 0 || !result.lastInsertId) {
    if (expiresAt != null) {
      const update = await db.execute(
        `UPDATE messages SET expires_at = $1
 WHERE account_id = $2 AND chat_id = $3 AND signal_timestamp = $4
 AND direction = $5 AND expires_at IS NULL`,
        [
          expiresAt,
          input.accountId,
          input.chatId,
          input.signalTimestamp,
          input.direction,
        ],
      );
      if (update.rowsAffected > 0) {
        const row = await selectOne<MessageRow>(
          `SELECT ${MESSAGE_COLUMNS} FROM messages
 WHERE account_id = $1 AND chat_id = $2 AND signal_timestamp = $3
 AND direction = $4`,
          [
            input.accountId,
            input.chatId,
            input.signalTimestamp,
            input.direction,
          ],
        );
        return row ? mapMessage(row) : null;
      }
    }
    return null;
  }

  return selectMessageById(result.lastInsertId);
}

async function findTargetMessage(
  accountId: number,
  chatIdentifier: string | null,
  targetTimestamp: number,
  filter: { direction?: MessageDirection; sender?: string | null } = {},
): Promise<Message | null> {
  if (!chatIdentifier) return null;
  const conditions = [
    "account_id = $1",
    "signal_timestamp = $2",
    "chat_id = (SELECT id FROM chats WHERE account_id = $1 AND identifier = $3)",
  ];
  const params: unknown[] = [accountId, targetTimestamp, chatIdentifier];

  if (filter.direction !== undefined) {
    params.push(filter.direction);
    conditions.push(`direction = $${params.length}`);
  }
  if (filter.sender !== undefined) {
    if (!filter.sender) return null;
    params.push(filter.sender);
    conditions.push(`sender = $${params.length}`);
  }

  const row = await selectOne<MessageRow>(
    `SELECT ${MESSAGE_COLUMNS} FROM messages
     WHERE ${conditions.join(" AND ")}
     ORDER BY id DESC LIMIT 1`,
    params,
  );
  return row ? mapMessage(row) : null;
}

async function touchChat(chatId: number, now = Date.now()): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE chats SET updated_at = $1 WHERE id = $2", [
    now,
    chatId,
  ]);
}

export async function updateMessageSendResult(
  messageId: number,
  signalTimestamp: number,
  failed: boolean,
): Promise<Message | null> {
  const db = await getDb();
  const result = await db.execute(
    `UPDATE OR IGNORE messages
     SET signal_timestamp = $1, failed = $2
     WHERE id = $3`,
    [signalTimestamp, failed ? 1 : 0, messageId],
  );
  if (result.rowsAffected === 0) {
    await db.execute("UPDATE messages SET failed = $1 WHERE id = $2", [
      failed ? 1 : 0,
      messageId,
    ]);
  }
  return selectMessageById(messageId);
}

export async function editMessageContent(
  accountId: number,
  chatIdentifier: string | null,
  targetTimestamp: number,
  body: string | null,
  attachmentsJson: string | null,
  messageType: MessageType,
  direction: MessageDirection,
  sender: string | null,
): Promise<Message | null> {
  const target = await findTargetMessage(
    accountId,
    chatIdentifier,
    targetTimestamp,
    { direction, sender },
  );
  if (!target || target.messageType === "deleted") return null;
  const db = await getDb();
  await db.execute(
    `UPDATE messages
     SET body = $1, attachments_json = $2, message_type = $3
     WHERE id = $4`,
    [body, attachmentsJson, messageType, target.id],
  );
  await touchChat(target.chatId);
  return selectMessageById(target.id);
}

export async function markMessageDeletedByTarget(
  accountId: number,
  chatIdentifier: string | null,
  targetTimestamp: number,
  direction: MessageDirection,
  sender: string | null,
): Promise<Message | null> {
  const target = await findTargetMessage(
    accountId,
    chatIdentifier,
    targetTimestamp,
    { direction, sender },
  );
  if (!target || target.messageType === "deleted") return target;
  const db = await getDb();
  await db.execute(
    `UPDATE messages
     SET body = NULL, attachments_json = NULL, reactions_json = '[]', message_type = 'deleted'
     WHERE id = $1`,
    [target.id],
  );
  await touchChat(target.chatId);
  return selectMessageById(target.id);
}

export async function getLatestMessages(
  chatIds: number[],
): Promise<Record<number, Message>> {
  if (chatIds.length === 0) return {};
  const placeholders = chatIds.map((_, index) => `$${index + 1}`).join(", ");
  const db = await getDb();
  const rows = await db.select<MessageRow[]>(
    `SELECT ${MESSAGE_COLUMNS} FROM messages
     WHERE chat_id IN (${placeholders})
       AND id = (
         SELECT lm.id FROM messages lm
         WHERE lm.chat_id = messages.chat_id
         ORDER BY lm.signal_timestamp DESC, lm.id DESC
         LIMIT 1
       )`,
    chatIds,
  );
  const latest: Record<number, Message> = {};
  for (const row of rows) {
    const message = mapMessage(row);
    latest[message.chatId] = message;
  }
  return latest;
}

export async function listMessages(
  chatId: number,
  limit = 100,
  beforeTimestamp?: number,
): Promise<Message[]> {
  const db = await getDb();
  const safeLimit = Math.min(Math.max(limit, 1), 500);
  const rows =
    beforeTimestamp !== undefined
      ? await db.select<MessageRow[]>(
          `SELECT ${MESSAGE_COLUMNS} FROM messages
 WHERE chat_id = $1 AND signal_timestamp < $2
 ORDER BY signal_timestamp DESC, id DESC LIMIT $3`,
          [chatId, beforeTimestamp, safeLimit],
        )
      : await db.select<MessageRow[]>(
          `SELECT ${MESSAGE_COLUMNS} FROM messages
 WHERE chat_id = $1
 ORDER BY signal_timestamp DESC, id DESC LIMIT $2`,
          [chatId, safeLimit],
        );
  return rows.reverse().map(mapMessage);
}

export async function applyReceipt(
  accountId: number,
  timestamps: number[],
  delivered: boolean,
  read: boolean,
  direction: MessageDirection = "outgoing",
): Promise<Message[]> {
  const unique = [
    ...new Set(timestamps.filter((value) => Number.isFinite(value))),
  ];
  if (unique.length === 0 || (!delivered && !read)) return [];

  const placeholders = unique.map((_, index) => `$${index + 3}`).join(", ");
  const assignments = read
    ? "is_delivered = 1, is_read = 1"
    : "is_delivered = 1";
  const params = [accountId, direction, ...unique];
  const db = await getDb();

  await db.execute(
    `UPDATE messages SET ${assignments}
 WHERE account_id = $1 AND direction = $2
 AND signal_timestamp IN (${placeholders})`,
    params,
  );

  const rows = await db.select<MessageRow[]>(
    `SELECT ${MESSAGE_COLUMNS} FROM messages
 WHERE account_id = $1 AND direction = $2
 AND signal_timestamp IN (${placeholders})
 ORDER BY signal_timestamp ASC, id ASC`,
    params,
  );
  return rows.map(mapMessage);
}

export async function getNextMessageExpiry(): Promise<number | null> {
  const row = await selectOne<{ expiresAt: number | null }>(
    "SELECT MIN(expires_at) AS expiresAt FROM messages WHERE expires_at IS NOT NULL",
  );
  return row?.expiresAt ?? null;
}

export async function purgeExpiredMessages(
  now = Date.now(),
): Promise<Message[]> {
  const db = await getDb();
  const rows = await db.select<MessageRow[]>(
    `SELECT ${MESSAGE_COLUMNS} FROM messages
 WHERE expires_at IS NOT NULL AND expires_at <= $1
 ORDER BY expires_at ASC, id ASC`,
    [now],
  );
  if (rows.length === 0) return [];

  await db.execute("PRAGMA secure_delete = ON");
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map((_, index) => `$${index + 1}`).join(", ");
  await db.execute(`DELETE FROM messages WHERE id IN (${placeholders})`, ids);

  const chatIds = [...new Set(rows.map((row) => row.chatId))];
  const chatPlaceholders = chatIds
    .map((_, index) => `$${index + 2}`)
    .join(", ");
  await db.execute(
    `UPDATE chats SET updated_at = $1 WHERE id IN (${chatPlaceholders})`,
    [now, ...chatIds],
  );
  await db.select("PRAGMA wal_checkpoint(TRUNCATE)");
  return rows.map(mapMessage);
}

export async function vacuumDatabase(): Promise<void> {
  const db = await getDb();
  await db.select("PRAGMA wal_checkpoint(TRUNCATE)");
  await db.execute("VACUUM");
  await db.select("PRAGMA wal_checkpoint(TRUNCATE)");
}

export async function markIncomingRead(chatId: number): Promise<Message[]> {
  const db = await getDb();
  const rows = await db.select<MessageRow[]>(
    `SELECT ${MESSAGE_COLUMNS} FROM messages
 WHERE chat_id = $1 AND direction = 'incoming' AND is_read = 0
 AND message_type <> 'system'
 ORDER BY signal_timestamp ASC, id ASC`,
    [chatId],
  );
  if (rows.length === 0) return [];

  await db.execute(
    "UPDATE messages SET is_read = 1, is_delivered = 1 WHERE chat_id = $1 AND direction = 'incoming' AND is_read = 0 AND message_type <> 'system'",
    [chatId],
  );
  return rows.map((row) => mapMessage({ ...row, isRead: 1, isDelivered: 1 }));
}

export async function applyReaction(
  accountId: number,
  chatIdentifier: string,
  chatType: ChatType,
  chatName: string | null,
  targetTimestamp: number,
  emoji: string,
  reactor: string,
  remove: boolean,
): Promise<Message | null> {
  const chat = await getOrCreateChat(
    accountId,
    chatIdentifier,
    chatType,
    chatName,
  );
  const target = await findTargetMessage(
    accountId,
    chat.identifier,
    targetTimestamp,
  );
  if (!target) return null;

  const reactions = target.reactions.filter(
    (reaction) => reaction.sender !== reactor,
  );
  if (!remove) {
    reactions.push({ sender: reactor, emoji });
  }
  const db = await getDb();
  await db.execute("UPDATE messages SET reactions_json = $1 WHERE id = $2", [
    JSON.stringify(reactions),
    target.id,
  ]);
  return { ...target, reactions };
}

async function deleteScopedMessages(
  scope: HistoryScope,
  options: { chatId?: number; accountId?: number },
): Promise<number> {
  const db = await getDb();
  const now = Date.now();
  if (scope === "chat") {
    if (!options.chatId) throw new Error("Chat is required.");
    const result = await db.execute("DELETE FROM messages WHERE chat_id = $1", [
      options.chatId,
    ]);
    await touchChat(options.chatId, now);
    return result.rowsAffected;
  }
  if (scope === "account") {
    if (!options.accountId) throw new Error("Account is required.");
    const result = await db.execute(
      "DELETE FROM messages WHERE account_id = $1",
      [options.accountId],
    );
    await db.execute(
      "UPDATE chats SET updated_at = $1 WHERE account_id = $2",
      [now, options.accountId],
    );
    return result.rowsAffected;
  }
  const result = await db.execute("DELETE FROM messages");
  await db.execute("UPDATE chats SET updated_at = $1", [now]);
  return result.rowsAffected;
}

export async function deleteMessageHistory(
  scope: HistoryScope,
  options: { chatId?: number; accountId?: number } = {},
): Promise<number> {
  return deleteScopedMessages(scope, options);
}

export async function removeAccount(accountId: number): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM messages WHERE account_id = $1", [accountId]);
  await db.execute("DELETE FROM profiles WHERE account_id = $1", [accountId]);
  await db.execute("DELETE FROM chats WHERE account_id = $1", [accountId]);
  await db.execute("DELETE FROM accounts WHERE id = $1", [accountId]);
}

export async function upsertProfile(
  accountId: number,
  identifier: string,
  number?: string | null,
  uuid?: string | null,
  name?: string | null,
): Promise<Profile> {
  const ident = identifier.trim();
  if (!ident) throw new Error("Profile identifier is required.");
  const db = await getDb();
  await db.execute(
    `INSERT INTO profiles (account_id, identifier, number, uuid, name)
 VALUES ($1, $2, $3, $4, $5)
 ON CONFLICT(account_id, identifier) DO UPDATE SET
 number = COALESCE($3, profiles.number),
 uuid = COALESCE($4, profiles.uuid),
 name = COALESCE($5, profiles.name)`,
    [
      accountId,
      ident,
      number?.trim() || null,
      uuid?.trim() || null,
      name?.trim() || null,
    ],
  );
  const profile = await getProfile(accountId, ident);
  if (!profile) throw new Error("Profile was not persisted.");
  return profile;
}

export async function updateProfileAvatar(
  accountId: number,
  identifier: string,
  avatar: string | null,
): Promise<Profile> {
  const db = await getDb();
  await db.execute(
    "UPDATE profiles SET avatar = $1 WHERE account_id = $2 AND identifier = $3",
    [avatar, accountId, identifier],
  );
  const profile = await getProfile(accountId, identifier);
  if (!profile) throw new Error("Profile was not found.");
  return profile;
}

async function getProfile(
  accountId: number,
  identifier: string,
): Promise<Profile | null> {
  return selectOne<Profile>(
    `SELECT ${PROFILE_COLUMNS} FROM profiles WHERE account_id = $1 AND identifier = $2`,
    [accountId, identifier],
  );
}

export async function listProfiles(accountId?: number): Promise<Profile[]> {
  const db = await getDb();
  if (accountId === undefined) {
    return db.select<Profile[]>(
      `SELECT ${PROFILE_COLUMNS} FROM profiles
 ORDER BY COALESCE(name, number, identifier) COLLATE NOCASE ASC`,
    );
  }
  return db.select<Profile[]>(
    `SELECT ${PROFILE_COLUMNS} FROM profiles WHERE account_id = $1
 ORDER BY COALESCE(name, number, identifier) COLLATE NOCASE ASC`,
    [accountId],
  );
}
