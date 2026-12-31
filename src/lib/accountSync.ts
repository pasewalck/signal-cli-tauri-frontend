import {
  getOrCreateChat,
  listChats,
  setChatRemovedFromGroup,
  updateChatMembers,
  upsertProfile,
} from "./db";
import {
  SignalApiClient,
  contactDisplayName,
} from "./signalApi";
import type { SignalConfig } from "./store";
import type { Account, Profile } from "./types";
import { errorMessage, normalizeGroupIdentifier } from "./utils";

export interface SyncAccountChatsResult {
  profiles: Profile[];
  errors: string[];
}

export async function syncAccountChats(
  config: SignalConfig,
  account: Account,
): Promise<SyncAccountChatsResult> {
  const client = new SignalApiClient(config);
  const errors: string[] = [];

  try {
    const groups = await client.getSignalGroups(account.number);
    const activeGroups = new Set<string>();
    for (const group of groups) {
      if (!group.id) continue;
      const identifier = normalizeGroupIdentifier(group.id);
      const isMember = group.member !== false;
      if (isMember) activeGroups.add(identifier);
      const chat = await getOrCreateChat(
        account.id,
        identifier,
        "group",
        group.name ?? null,
      );
      await setChatRemovedFromGroup(chat.id, !isMember);
      if (Array.isArray(group.members)) {
        await updateChatMembers(chat.id, group.members);
      }
    }
    const groupChats = (await listChats(account.id)).filter(
      (chat) => chat.chatType === "group",
    );
    for (const chat of groupChats) {
      if (!activeGroups.has(chat.identifier)) {
        await setChatRemovedFromGroup(chat.id, true);
      }
    }
  } catch (e) {
    errors.push(`Could not load Signal groups: ${errorMessage(e)}`);
  }

  const profiles: Profile[] = [];
  try {
    const contacts = await client.getContacts(account.number);
    for (const contact of contacts) {
      const identifier =
        (contact.number ?? "").trim() || (contact.uuid ?? "").trim();
      if (!identifier) continue;
      if (
        identifier === account.number ||
        (account.uuid !== null && identifier === account.uuid)
      ) {
        continue;
      }
      const name = contactDisplayName(contact);
      await getOrCreateChat(account.id, identifier, "direct", name);
      profiles.push(
        await upsertProfile(
          account.id,
          identifier,
          contact.number ?? null,
          contact.uuid ?? null,
          name,
        ),
      );
    }
  } catch (e) {
    errors.push(`Could not load Signal contacts: ${errorMessage(e)}`);
  }

  return { profiles, errors };
}
