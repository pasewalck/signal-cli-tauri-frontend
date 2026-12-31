import {
  applyReaction,
  applyReceipt,
  editMessageContent,
  getChat,
  getChatByIdentifier,
  getChatMembers,
  getOrCreateChat,
  insertMessage,
  listProfiles,
  markMessageDeletedByTarget,
  setChatExpiration,
  setChatRemovedFromGroup,
  updateChatMembers,
  upsertProfile,
} from "./db";
import type {
  Account,
  Chat,
  ChatType,
  Message,
  MessageDirection,
  MessageType,
  Profile,
} from "./types";
import {
  disappearingUpdateMessage,
  normalizeGroupIdentifier,
} from "./utils";

type JsonObject = Record<string, unknown>;

interface ParsedProfile {
  identifier: string;
  number: string | null;
  uuid: string | null;
  name: string | null;
}

interface ParsedMessage {
  chatIdentifier: string;
  chatType: ChatType;
  chatName: string | null;
  signalTimestamp: number;
  direction: MessageDirection;
  sender: string | null;
  body: string | null;
  messageType: MessageType;
  failed: boolean;
  attachmentsJson: string | null;
  expiresAt: number | null;
  expirationTime?: number;
  profile: ParsedProfile | null;
}

export interface IngestResult {
  chat?: Chat;
  message?: Message | null;
  profile?: Profile | null;
  updatedMessages?: Message[];
}

interface ParsedEdit {
  chatIdentifier: string | null;
  targetTimestamp: number;
  body: string | null;
  attachmentsJson: string | null;
  profile: ParsedProfile | null;
  direction: MessageDirection;
  sender: string | null;
}

interface ParsedDeletion {
  chatIdentifier: string | null;
  targetTimestamp: number;
  direction: MessageDirection;
  sender: string | null;
}

interface ParsedReaction {
  chatIdentifier: string;
  chatType: ChatType;
  chatName: string | null;
  targetTimestamp: number;
  emoji: string;
  reactor: string;
  remove: boolean;
  profile: ParsedProfile | null;
}

interface Destination {
  identifier: string | null;
  number: string | null;
  uuid: string | null;
}

interface GroupRef {
  identifier: string;
  name: string | null;
}

interface ParsedGroupUpdate {
  chatIdentifier: string;
  chatName: string | null;
  signalTimestamp: number;
  direction: MessageDirection;
  sender: string | null;
  profile: ParsedProfile | null;
  expirationTime?: number;
}

export interface ResolvedGroup {
  name: string | null;
  members: string[];
  found?: boolean;
}

export interface IngestOptions {
  resolveGroup?: (identifier: string) => Promise<ResolvedGroup | null>;
  onResult?: (result: IngestResult) => void;
  onError?: (error: unknown, envelope: JsonObject) => void;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function identString(value: unknown): string | null {
  const text = optString(value)?.trim();
  return text ? text : null;
}

function jsonInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value))
    return Math.trunc(value);
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return null;
}

function dataMessageFrom(value: JsonObject): JsonObject | null {
  return isObject(value.dataMessage) ? value.dataMessage : null;
}

function sentMessageFrom(envelope: JsonObject): JsonObject | null {
  const syncMessage = isObject(envelope.syncMessage)
    ? envelope.syncMessage
    : null;
  return syncMessage && isObject(syncMessage.sentMessage)
    ? syncMessage.sentMessage
    : null;
}

function senderFromEnvelope(envelope: JsonObject): ParsedProfile | null {
  const number =
    identString(envelope.sourceNumber) ?? identString(envelope.source);
  const uuid = identString(envelope.sourceUuid);
  const name = identString(envelope.sourceName);
  const identifier = number ?? uuid ?? identString(envelope.source);
  return identifier ? { identifier, number, uuid, name } : null;
}

function sentDestination(sentMessage: JsonObject): Destination {
  const number =
    identString(sentMessage.destinationNumber) ??
    identString(sentMessage.destination);
  const uuid = identString(sentMessage.destinationUuid);
  return {
    identifier:
      number ?? uuid ?? identString(sentMessage.destination),
    number,
    uuid,
  };
}

function groupInfoFrom(value: JsonObject, key: string): JsonObject | null {
  return isObject(value[key]) ? value[key] : null;
}

function isGroupUpdateInfo(info: JsonObject | null): boolean {
  if (!info) return false;
  const type = identString(info.type);
  return type !== null && type.toUpperCase() === "UPDATE";
}

function groupFrom(value: JsonObject, key: string): GroupRef | null {
  const group = groupInfoFrom(value, key);
  if (!group) return null;
  const rawId = identString(group.id) ?? identString(group.groupId);
  if (!rawId) return null;
  return {
    identifier: normalizeGroupIdentifier(rawId),
    name: identString(group.name) ?? identString(group.groupName),
  };
}

function attachmentsJson(value: JsonObject): string | null {
  const attachments = value.attachments;
  if (Array.isArray(attachments) && attachments.length > 0) {
    return JSON.stringify(attachments);
  }
  return null;
}

function remoteDeleteTarget(remoteDelete: JsonObject): number | null {
  return (
    jsonInt(remoteDelete.targetTimestamp) ??
    jsonInt(remoteDelete.timestamp) ??
    jsonInt(remoteDelete.targetSentTimestamp)
  );
}

function chatTarget(
  group: GroupRef | null,
  directIdentifier: string | null,
): string | null {
  return group ? group.identifier : directIdentifier;
}

function parseExpirationUpdate(
  envelope: JsonObject,
  source: JsonObject,
  accountNumber: string,
  outgoing: boolean,
): ParsedMessage | null {
  const group = groupFrom(source, "groupInfo");
  const timestamp =
    jsonInt(source.timestamp) ?? jsonInt(envelope.timestamp) ?? Date.now();
  const expiresInSeconds = jsonInt(source.expiresInSeconds) ?? 0;
  const expirationTime = Math.max(0, expiresInSeconds);
  const body = disappearingUpdateMessage(expiresInSeconds);

  if (outgoing) {
    const destination = sentDestination(source);
    return {
      chatIdentifier:
        chatTarget(group, destination.identifier) ?? accountNumber,
      chatType: group ? "group" : "direct",
      chatName: group ? group.name : null,
      signalTimestamp: timestamp,
      direction: "outgoing",
      sender: accountNumber,
      body,
      messageType: "system",
      failed: false,
      attachmentsJson: null,
      expiresAt: null,
      expirationTime,
      profile:
        !group && destination.identifier
          ? {
              identifier: destination.identifier,
              number: destination.number,
              uuid: destination.uuid,
              name: null,
            }
          : null,
    };
  }

  const sender = senderFromEnvelope(envelope);
  if (!sender) return null;
  return {
    chatIdentifier: chatTarget(group, sender.identifier) as string,
    chatType: group ? "group" : "direct",
    chatName: group ? group.name : sender.name,
    signalTimestamp: timestamp,
    direction: "incoming",
    sender: sender.identifier,
    body,
    messageType: "system",
    failed: false,
    attachmentsJson: null,
    expiresAt: null,
    expirationTime,
    profile: sender,
  };
}

function parseGroupUpdate(
  envelope: JsonObject,
  accountNumber: string,
): ParsedGroupUpdate | null {
  const dataMessage = dataMessageFrom(envelope);
  if (dataMessage) {
    if (dataMessage.isExpirationUpdate === true) return null;
    const info = groupInfoFrom(dataMessage, "groupInfo");
    if (!isGroupUpdateInfo(info)) return null;
    const group = groupFrom(dataMessage, "groupInfo");
    if (!group) return null;
    const sender = senderFromEnvelope(envelope);
    const expires = jsonInt(dataMessage.expiresInSeconds);
    return {
      chatIdentifier: group.identifier,
      chatName: group.name,
      signalTimestamp:
        jsonInt(dataMessage.timestamp) ??
        jsonInt(envelope.timestamp) ??
        Date.now(),
      direction: "incoming",
      sender: sender?.identifier ?? null,
      profile: sender,
      expirationTime: expires !== null ? Math.max(0, expires) : undefined,
    };
  }

  const sentMessage = sentMessageFrom(envelope);
  if (sentMessage) {
    if (sentMessage.isExpirationUpdate === true) return null;
    const info = groupInfoFrom(sentMessage, "groupInfo");
    if (!isGroupUpdateInfo(info)) return null;
    const group = groupFrom(sentMessage, "groupInfo");
    if (!group) return null;
    const expires = jsonInt(sentMessage.expiresInSeconds);
    return {
      chatIdentifier: group.identifier,
      chatName: group.name,
      signalTimestamp:
        jsonInt(sentMessage.timestamp) ??
        jsonInt(envelope.timestamp) ??
        Date.now(),
      direction: "outgoing",
      sender: accountNumber,
      profile: null,
      expirationTime: expires !== null ? Math.max(0, expires) : undefined,
    };
  }

  return null;
}

function parseEnvelope(
  envelope: JsonObject,
  accountNumber: string,
  receivedAt: number,
): ParsedMessage | null {
  const dataMessage = dataMessageFrom(envelope);
  if (dataMessage) {
    if (isObject(dataMessage.reaction)) return null;
    if (isObject(dataMessage.remoteDelete)) return null;
    if (dataMessage.isExpirationUpdate === true) {
      return parseExpirationUpdate(envelope, dataMessage, accountNumber, false);
    }
    return parseDataMessage(envelope, dataMessage, receivedAt);
  }

  const sentMessage = sentMessageFrom(envelope);
  if (sentMessage) {
    if (isObject(sentMessage.reaction)) return null;
    if (isObject(sentMessage.remoteDelete)) return null;
    if (isObject(sentMessage.editMessage)) return null;
    if (sentMessage.isExpirationUpdate === true) {
      return parseExpirationUpdate(envelope, sentMessage, accountNumber, true);
    }
    return parseSentMessage(envelope, sentMessage, accountNumber, receivedAt);
  }

  return null;
}

function parseEdit(
  envelope: JsonObject,
  accountNumber: string,
): ParsedEdit | null {
  const dataEdit = isObject(envelope.editMessage)
    ? envelope.editMessage
    : null;
  if (dataEdit && isObject(dataEdit.dataMessage)) {
    const dataMessage = dataEdit.dataMessage;
    const targetTimestamp =
      jsonInt(dataEdit.targetSentTimestamp) ?? jsonInt(dataMessage.timestamp);
    if (targetTimestamp === null) return null;

    const sender = senderFromEnvelope(envelope);
    const group = groupFrom(dataMessage, "groupInfo");
    return {
      chatIdentifier: chatTarget(group, sender?.identifier ?? null),
      targetTimestamp,
      body: optString(dataMessage.message),
      attachmentsJson: attachmentsJson(dataMessage),
      profile: sender,
      direction: "incoming",
      sender: sender?.identifier ?? null,
    };
  }

  const sentMessage = sentMessageFrom(envelope);
  const syncEdit =
    sentMessage && isObject(sentMessage.editMessage)
      ? sentMessage.editMessage
      : null;
  if (syncEdit && isObject(syncEdit.dataMessage)) {
    const dataMessage = syncEdit.dataMessage;
    const targetTimestamp =
      jsonInt(syncEdit.targetSentTimestamp) ?? jsonInt(dataMessage.timestamp);
    if (targetTimestamp === null) return null;

    const group =
      groupFrom(dataMessage, "groupInfo") ??
      (sentMessage ? groupFrom(sentMessage, "groupInfo") : null);
    const chatIdentifier =
      chatTarget(group, null) ??
      (sentMessage ? sentDestination(sentMessage).identifier : null);

    return {
      chatIdentifier,
      targetTimestamp,
      body: optString(dataMessage.message),
      attachmentsJson: attachmentsJson(dataMessage),
      profile: null,
      direction: "outgoing",
      sender: accountNumber,
    };
  }

  return null;
}

function parseDeletion(
  envelope: JsonObject,
  accountNumber: string,
): ParsedDeletion | null {
  const dataMessage = dataMessageFrom(envelope);
  if (dataMessage && isObject(dataMessage.remoteDelete)) {
    const targetTimestamp = remoteDeleteTarget(dataMessage.remoteDelete);
    if (targetTimestamp === null) return null;

    const sender = senderFromEnvelope(envelope);
    const group = groupFrom(dataMessage, "groupInfo");
    return {
      chatIdentifier: chatTarget(group, sender?.identifier ?? null),
      targetTimestamp,
      direction: "incoming",
      sender: sender?.identifier ?? null,
    };
  }

  const sentMessage = sentMessageFrom(envelope);
  if (sentMessage && isObject(sentMessage.remoteDelete)) {
    const targetTimestamp = remoteDeleteTarget(sentMessage.remoteDelete);
    if (targetTimestamp === null) return null;

    const group = groupFrom(sentMessage, "groupInfo");
    return {
      chatIdentifier: chatTarget(
        group,
        sentDestination(sentMessage).identifier,
      ),
      targetTimestamp,
      direction: "outgoing",
      sender: accountNumber,
    };
  }

  return null;
}

function parseReaction(
  envelope: JsonObject,
  accountNumber: string,
): ParsedReaction | null {
  const dataMessage = dataMessageFrom(envelope);
  if (dataMessage && isObject(dataMessage.reaction)) {
    const reaction = dataMessage.reaction;
    const emoji = identString(reaction.emoji);
    const targetTimestamp = jsonInt(reaction.targetSentTimestamp);
    if (!emoji || targetTimestamp === null) return null;

    const sender = senderFromEnvelope(envelope);
    if (!sender) return null;

    const group = groupFrom(dataMessage, "groupInfo");
    return {
      chatIdentifier: chatTarget(group, sender.identifier) as string,
      chatType: group ? "group" : "direct",
      chatName: group ? group.name : sender.name,
      targetTimestamp,
      emoji,
      reactor: sender.identifier,
      remove: reaction.isRemove === true || reaction.remove === true,
      profile: sender,
    };
  }

  const sentMessage = sentMessageFrom(envelope);
  if (sentMessage && isObject(sentMessage.reaction)) {
    const reaction = sentMessage.reaction;
    const emoji = identString(reaction.emoji);
    const targetTimestamp = jsonInt(reaction.targetSentTimestamp);
    if (!emoji || targetTimestamp === null) return null;

    const destination = sentDestination(sentMessage);
    const group = groupFrom(sentMessage, "groupInfo");

    return {
      chatIdentifier: group
        ? group.identifier
        : (destination.identifier ?? accountNumber),
      chatType: group ? "group" : "direct",
      chatName: group ? group.name : null,
      targetTimestamp,
      emoji,
      reactor: accountNumber,
      remove: reaction.isRemove === true || reaction.remove === true,
      profile:
        !group && destination.identifier
          ? {
              identifier: destination.identifier,
              number: destination.number,
              uuid: destination.uuid,
              name: null,
            }
          : null,
    };
  }

  return null;
}

function parseDataMessage(
  envelope: JsonObject,
  dataMessage: JsonObject,
  receivedAt: number,
): ParsedMessage | null {
  const sender = senderFromEnvelope(envelope);
  if (!sender) return null;

  const timestamp =
    jsonInt(dataMessage.timestamp) ?? jsonInt(envelope.timestamp) ?? Date.now();
  const group = groupFrom(dataMessage, "groupInfo");
  const expiresInSeconds = jsonInt(dataMessage.expiresInSeconds);
  const expiresAt =
    expiresInSeconds !== null && expiresInSeconds > 0
      ? receivedAt + expiresInSeconds * 1000
      : null;

  return {
    chatIdentifier: chatTarget(group, sender.identifier) as string,
    chatType: group ? "group" : "direct",
    chatName: group ? group.name : sender.name,
    signalTimestamp: timestamp,
    direction: "incoming",
    sender: sender.identifier,
    body: optString(dataMessage.message),
    messageType: "text",
    failed: false,
    attachmentsJson: attachmentsJson(dataMessage),
    expiresAt,
    expirationTime:
      expiresInSeconds !== null
        ? Math.max(0, expiresInSeconds)
        : undefined,
    profile: sender,
  };
}

function parseSentMessage(
  envelope: JsonObject,
  sentMessage: JsonObject,
  accountNumber: string,
  receivedAt: number,
): ParsedMessage | null {
  const destination = sentDestination(sentMessage);
  const timestamp =
    jsonInt(sentMessage.timestamp) ??
    jsonInt(envelope.timestamp) ??
    Date.now();
  const group = groupFrom(sentMessage, "groupInfo");
  const expiresInSeconds = jsonInt(sentMessage.expiresInSeconds);
  const expiresAt =
    expiresInSeconds !== null && expiresInSeconds > 0
      ? receivedAt + expiresInSeconds * 1000
      : null;

  return {
    chatIdentifier:
      chatTarget(group, destination.identifier) ?? accountNumber,
    chatType: group ? "group" : "direct",
    chatName: group ? group.name : null,
    signalTimestamp: timestamp,
    direction: "outgoing",
    sender: accountNumber,
    body: optString(sentMessage.message),
    messageType: "text",
    failed: false,
    attachmentsJson: attachmentsJson(sentMessage),
    expiresAt,
    expirationTime:
      expiresInSeconds !== null
        ? Math.max(0, expiresInSeconds)
        : undefined,
    profile:
      !group && destination.identifier
        ? {
            identifier: destination.identifier,
            number: destination.number,
            uuid: destination.uuid,
            name: null,
          }
        : null,
  };
}

function extractEnvelopes(value: unknown): JsonObject[] {
  if (Array.isArray(value)) return value.flatMap(extractEnvelopes);
  if (!isObject(value)) return [];
  if (isObject(value.envelope)) return [value.envelope];
  if (isObject(value.params)) return extractEnvelopes(value.params);
  if (isObject(value.result)) return extractEnvelopes(value.result);
  if (Array.isArray(value.payload)) return extractEnvelopes(value.payload);
  return [];
}

function parseTimestamps(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => jsonInt(item))
    .filter((item): item is number => item !== null);
}

async function applyReceiptsFromEnvelope(
  account: Account,
  envelope: JsonObject,
): Promise<Message[]> {
  const updated: Message[] = [];

  const receipt = isObject(envelope.receiptMessage)
    ? envelope.receiptMessage
    : null;
  if (receipt) {
    const timestamps = parseTimestamps(receipt.timestamps);
    const read = receipt.isRead === true || receipt.isViewed === true;
    const delivered = receipt.isDelivery === true || read;
    updated.push(
      ...(await applyReceipt(
        account.id,
        timestamps,
        delivered,
        read,
        "outgoing",
      )),
    );
  }

  const syncMessage = isObject(envelope.syncMessage)
    ? envelope.syncMessage
    : null;
  if (syncMessage && Array.isArray(syncMessage.readMessages)) {
    for (const entry of syncMessage.readMessages) {
      if (!isObject(entry)) continue;
      const timestamps = parseTimestamps(entry.timestamps);
      updated.push(
        ...(await applyReceipt(account.id, timestamps, true, true, "incoming")),
      );
    }
  }

  return updated;
}

async function persistProfile(
  accountId: number,
  profile: ParsedProfile | null,
): Promise<Profile | null> {
  if (!profile) return null;
  return upsertProfile(
    accountId,
    profile.identifier,
    profile.number,
    profile.uuid,
    profile.name,
  );
}

function isSelfMember(account: Account, identifier: string): boolean {
  return (
    identifier === account.number ||
    (account.uuid !== null && identifier === account.uuid)
  );
}

function memberDisplayName(
  account: Account,
  profiles: Profile[],
  identifier: string,
): string {
  if (isSelfMember(account, identifier)) return "You";
  const profile = profiles.find(
    (item) =>
      item.identifier === identifier ||
      item.number === identifier ||
      item.uuid === identifier,
  );
  return (
    profile?.name?.trim() ||
    profile?.profileName?.trim() ||
    profile?.number?.trim() ||
    identifier
  );
}

function formatMemberList(
  account: Account,
  profiles: Profile[],
  identifiers: string[],
): string {
  return identifiers
    .map((identifier) => memberDisplayName(account, profiles, identifier))
    .join(", ");
}

async function ingestGroupUpdate(
  account: Account,
  update: ParsedGroupUpdate,
  resolveGroup?: IngestOptions["resolveGroup"],
): Promise<IngestResult[]> {
  const existing = await getChatByIdentifier(
    account.id,
    update.chatIdentifier,
  );
  const resolved = resolveGroup
    ? await resolveGroup(update.chatIdentifier)
    : null;
  const chatName = resolved?.name ?? update.chatName ?? existing?.name ?? null;
  const chat = await getOrCreateChat(
    account.id,
    update.chatIdentifier,
    "group",
    chatName,
  );
  const profile = await persistProfile(account.id, update.profile);
  const previousMembers = existing ? await getChatMembers(existing.id) : null;
  const groupMissing = resolved?.found === false;
  const nextMembers = groupMissing ? null : (resolved?.members ?? null);
  const lines: string[] = [];
  const previousRemoved = existing?.removedFromGroup ?? false;
  const selfInNextMembers =
    nextMembers === null
      ? null
      : nextMembers.some((member) => isSelfMember(account, member));
  const ownRemoved =
    groupMissing ||
    (selfInNextMembers !== null &&
      nextMembers !== null &&
      nextMembers.length > 0 &&
      !selfInNextMembers);
  let removedMembers: string[] = [];

  if (
    existing?.name &&
    resolved?.name &&
    existing.name !== resolved.name
  ) {
    lines.push(`Group name changed to ${resolved.name}`);
  }

  if (nextMembers) {
    if (previousMembers) {
      const previousSet = new Set(previousMembers);
      const nextSet = new Set(nextMembers);
      const added = nextMembers.filter((member) => !previousSet.has(member));
      const removed = previousMembers.filter((member) => !nextSet.has(member));
      removedMembers = removed;
      if (added.length > 0 || removed.length > 0) {
        const profiles = await listProfiles(account.id);
        if (added.length > 0) {
          lines.push(
            `${formatMemberList(account, profiles, added)} joined the group`,
          );
        }
        if (removed.length > 0) {
          lines.push(
            `${formatMemberList(account, profiles, removed)} left the group`,
          );
        }
      }
    }
    await updateChatMembers(chat.id, nextMembers);
  }

  const selfInRemoved = removedMembers.some((member) =>
    isSelfMember(account, member),
  );
  if (ownRemoved && !previousRemoved && !selfInRemoved) {
    lines.push("You were removed from the group");
  }

  let nextRemoved = previousRemoved;
  if (ownRemoved) {
    nextRemoved = true;
  } else if (
    resolved &&
    resolved.found !== false &&
    selfInNextMembers === true
  ) {
    nextRemoved = false;
  }
  if (nextRemoved !== previousRemoved) {
    await setChatRemovedFromGroup(chat.id, nextRemoved);
  }

  const previousExpiration = existing?.expirationTime ?? null;
  if (update.expirationTime !== undefined) {
    const timerChanged =
      previousExpiration !== null
        ? previousExpiration !== update.expirationTime
        : lines.length === 0;
    if (timerChanged) {
      lines.push(disappearingUpdateMessage(update.expirationTime));
    }
    await setChatExpiration(chat.id, update.expirationTime);
  }
  if (lines.length === 0) lines.push("Group updated");

  const inserted: Message[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const message = await insertMessage({
      accountId: account.id,
      chatId: chat.id,
      signalTimestamp: update.signalTimestamp + index,
      direction: update.direction,
      sender: update.sender,
      body: lines[index],
      messageType: "system",
      failed: false,
      attachmentsJson: null,
      expiresAt: null,
      isRead: true,
    });
    if (message) inserted.push(message);
  }

  const updatedChat = (await getChat(chat.id)) ?? chat;
  if (inserted.length === 0) {
    return [{ chat: updatedChat, message: null, profile }];
  }
  return inserted.map((message, index) => ({
    chat: updatedChat,
    message,
    profile: index === 0 ? profile : null,
  }));
}

export async function ingestSignalFrame(
  account: Account,
  frame: unknown,
  options: IngestOptions = {},
): Promise<IngestResult[]> {
  const results: IngestResult[] = [];
  const addResult = (result: IngestResult): void => {
    results.push(result);
    options.onResult?.(result);
  };

  for (const envelope of extractEnvelopes(frame)) {
    try {
      const updatedMessages = await applyReceiptsFromEnvelope(account, envelope);
      if (updatedMessages.length > 0) {
        addResult({ updatedMessages });
      }

      const deletion = parseDeletion(envelope, account.number);
      if (deletion) {
        const deleted = await markMessageDeletedByTarget(
          account.id,
          deletion.chatIdentifier,
          deletion.targetTimestamp,
          deletion.direction,
          deletion.sender,
        );
        if (deleted) {
          const chat = await getChat(deleted.chatId);
          addResult({
            updatedMessages: [deleted],
            chat: chat ?? undefined,
          });
        }
        continue;
      }

      const edit = parseEdit(envelope, account.number);
      if (edit) {
        await persistProfile(account.id, edit.profile);
        const updated = await editMessageContent(
          account.id,
          edit.chatIdentifier,
          edit.targetTimestamp,
          edit.body,
          edit.attachmentsJson,
          "text",
          edit.direction,
          edit.sender,
        );
        if (updated) {
          const chat = await getChat(updated.chatId);
          addResult({ updatedMessages: [updated], chat: chat ?? undefined });
        }
        continue;
      }

      const reaction = parseReaction(envelope, account.number);
      if (reaction) {
        await persistProfile(account.id, reaction.profile);
        const updated = await applyReaction(
          account.id,
          reaction.chatIdentifier,
          reaction.chatType,
          reaction.chatName,
          reaction.targetTimestamp,
          reaction.emoji,
          reaction.reactor,
          reaction.remove,
        );
        if (updated) {
          addResult({ updatedMessages: [updated] });
        }
        continue;
      }

      const groupUpdate = parseGroupUpdate(envelope, account.number);
      if (groupUpdate) {
        const groupResults = await ingestGroupUpdate(
          account,
          groupUpdate,
          options.resolveGroup,
        );
        for (const result of groupResults) addResult(result);
        continue;
      }

      const parsed = parseEnvelope(
        envelope,
        account.number,
        Date.now(),
      );
      if (!parsed) continue;

      const chat = await getOrCreateChat(
        account.id,
        parsed.chatIdentifier,
        parsed.chatType,
        parsed.chatName,
      );
      if (parsed.expirationTime !== undefined) {
        await setChatExpiration(chat.id, parsed.expirationTime);
      }
      const profile = await persistProfile(account.id, parsed.profile);
      const effectiveExpiration =
        parsed.expirationTime !== undefined
          ? parsed.expirationTime
          : (chat.expirationTime ?? 0);
      const expiresAt =
        parsed.messageType === "system"
          ? null
          : (parsed.expiresAt ??
            (effectiveExpiration > 0
              ? Date.now() + effectiveExpiration * 1000
              : null));

      const message = await insertMessage({
        accountId: account.id,
        chatId: chat.id,
        signalTimestamp: parsed.signalTimestamp,
        direction: parsed.direction,
        sender: parsed.sender,
        body: parsed.body,
        messageType: parsed.messageType,
        failed: parsed.failed,
        attachmentsJson: parsed.attachmentsJson,
        expiresAt,
        isRead: parsed.messageType === "system",
      });

      const updatedChat = (await getChat(chat.id)) ?? chat;
      addResult({ chat: updatedChat, message, profile });
    } catch (error) {
      if (options.onError) {
        options.onError(error, envelope);
      } else {
        console.error("Could not ingest Signal envelope");
      }
    }
  }

  return results;
}
