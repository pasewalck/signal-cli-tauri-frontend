import { ref, type Ref } from "vue";
import { updateProfileAvatar } from "../lib/db";
import { SignalApiClient } from "../lib/signalApi";
import type { SignalConfig } from "../lib/store";
import type { Account, Profile } from "../lib/types";
import { profileKey } from "../lib/utils";

export function useProfiles(options: {
  config: Ref<SignalConfig | null>;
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

  async function ensureProfileAvatars(
    account: Account,
    profileList: Profile[],
  ): Promise<void> {
    const queue = [...profileList];
    const workers = Math.min(4, queue.length);
    await Promise.all(
      Array.from({ length: workers }, async () => {
        while (queue.length > 0) {
          const profile = queue.shift();
          if (!profile) break;
          await ensureProfileAvatar(account, profile);
        }
      }),
    );
  }

  return {
    profiles,
    upsertProfileLocal,
    mergeProfiles,
    removeAccountProfiles,
    ensureProfileAvatars,
  };
}
