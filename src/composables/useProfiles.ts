import { ref, type Ref } from "vue";
import {
  updateAccountProfile,
  updateAccountUsername,
  updateProfileAvatar,
} from "../lib/db";
import { SignalApiClient } from "../lib/signalApi";
import type { SignalConfig } from "../lib/store";
import type { Account, Profile } from "../lib/types";
import { profileKey } from "../lib/utils";

export function useProfiles(options: {
  config: Ref<SignalConfig | null>;
  onAccountUpdated: (account: Account) => void;
}) {
  const profiles = ref<Record<string, Profile>>({});
  const avatarAttempts = new Set<string>();

  function upsertProfileLocal(profile: Profile): void {
    profiles.value = {
      ...profiles.value,
      [profileKey(profile.accountId, profile.identifier)]: profile,
    };
  }

  function mergeProfiles(profileList: Profile[]): void {
    const next = { ...profiles.value };
    for (const profile of profileList) {
      next[profileKey(profile.accountId, profile.identifier)] = profile;
    }
    profiles.value = next;
  }

  function removeAccountProfiles(accountId: number): void {
    const next = { ...profiles.value };
    for (const key of Object.keys(next)) {
      if (key.startsWith(`${accountId}:`)) delete next[key];
    }
    profiles.value = next;
    for (const key of [...avatarAttempts]) {
      if (key.startsWith(`${accountId}:`)) avatarAttempts.delete(key);
    }
  }

  async function ensureProfileAvatar(
    account: Account,
    profile: Profile,
  ): Promise<void> {
    const currentConfig = options.config.value;
    if (!currentConfig || !profile.uuid || profile.avatar) return;
    const attemptKey = `${account.id}:${profile.identifier}:${profile.uuid}`;
    if (avatarAttempts.has(attemptKey)) return;
    avatarAttempts.add(attemptKey);
    try {
      const avatar = await new SignalApiClient(currentConfig).getProfileAvatar(
        account.number,
        profile.uuid,
      );
      if (!avatar) return;
      const updated = await updateProfileAvatar(
        account.id,
        profile.identifier,
        avatar,
      );
      upsertProfileLocal(updated);
    } catch {
      // Avatars are optional; ignore missing or restricted avatar endpoints.
    }
  }

  async function syncProfileName(account: Account): Promise<void> {
    const currentConfig = options.config.value;
    if (!currentConfig) return;
    try {
      const profile = await new SignalApiClient(currentConfig).fetchProfile(
        account.number,
      );
      let updated = account;
      const nameChanged =
        profile.name !== null && profile.name !== (account.name ?? "");
      const aboutChanged = profile.about !== account.about;
      if (nameChanged || aboutChanged) {
        updated = await updateAccountProfile(
          account.id,
          profile.name ?? account.name ?? account.number,
          profile.about,
        );
      }
      if (profile.username !== account.username) {
        updated = await updateAccountUsername(account.id, profile.username);
      }
      if (updated !== account) options.onAccountUpdated(updated);
    } catch {
      // Fetching the profile is best-effort; the contacts endpoint may be restricted.
    }
  }

  function syncProfileNames(accounts: Account[]): void {
    for (const account of accounts) void syncProfileName(account);
  }

  return {
    profiles,
    upsertProfileLocal,
    mergeProfiles,
    removeAccountProfiles,
    ensureProfileAvatar,
    syncProfileName,
    syncProfileNames,
  };
}
