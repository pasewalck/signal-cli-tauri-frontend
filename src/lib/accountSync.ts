import {
  getOrCreateChat,
  updateChatMembers,
  upsertProfile,
} from "./db";
import {
  SignalApiClient,
  contactDisplayName,
} from "./signalApi";
import type { SignalConfig } from "./store";
import type { Account, Profile } from "./types";
import { normalizeGroupIdentifier } from "./utils";

export async function syncAccountChats(
  config: SignalConfig,
  account: Account,
): Promise<Profile[]> {
  const client = new SignalApiClient(config);

  try {
    const groups = await client.getSignalGroups(account.number);
    for (const group of groups) {
      if (!group.id) continue;
      const chat = await getOrCreateChat(
        account.id,
        normalizeGroupIdentifier(group.id),
        "group",
        group.name ?? null,
      );
      if (Array.isArray(group.members)) {
        await updateChatMembers(chat.id, group.members);
      }
    }
  } catch (e) {
    console.warn("Could not load Signal groups", e);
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
    console.warn("Could not load Signal contacts", e);
  }

  return profiles;
}
