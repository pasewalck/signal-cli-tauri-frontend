<script setup lang="ts">
import { computed, ref, watch } from "vue";
import BaseModal from "./BaseModal.vue";
import type { Account, Chat, Profile } from "../lib/types";
import {
  disappearingTimeLabel,
  formatTime,
  initials,
  profileFor,
} from "../lib/utils";
import { compactButtonClass, inputClass, sectionCardClass } from "../lib/ui";

const props = defineProps<{
  open: boolean;
  chat: Chat | null;
  account: Account | null;
  profiles: Record<string, Profile>;
  apiOnline: boolean;
  expirationUpdating: boolean;
}>();

const emit = defineEmits<{
  close: [];
  updateExpiration: [seconds: number];
}>();

const EXPIRATION_OPTIONS = [0, 30, 300, 3600, 28800, 86400, 604800];
const DEFAULT_MEMBER_LIMIT = 10;
const showAllMembers = ref(false);

const expirationValue = computed(() =>
  props.chat?.expirationTime == null
    ? "unknown"
    : String(props.chat.expirationTime),
);

const expirationOptions = computed(() => {
  const values = [...EXPIRATION_OPTIONS];
  const current = props.chat?.expirationTime;
  if (current != null && !values.includes(current)) values.push(current);
  return values.map((seconds) => ({
    value: String(seconds),
    label: disappearingTimeLabel(seconds),
  }));
});

const removedFromGroup = computed(
  () => props.chat?.chatType === "group" && props.chat.removedFromGroup,
);

const expirationDisabled = computed(
  () =>
    !props.apiOnline ||
    props.expirationUpdating ||
    removedFromGroup.value ||
    !props.chat,
);

interface MemberRow {
  identifier: string;
  name: string;
  secondary: string | null;
  avatar: string | null;
  isSelf: boolean;
}

function findMemberProfile(
  accountId: number,
  identifier: string,
): Profile | undefined {
  const direct = profileFor(props.profiles, accountId, identifier);
  if (direct) return direct;
  return Object.values(props.profiles).find(
    (profile) =>
      profile.accountId === accountId &&
      (profile.number === identifier || profile.uuid === identifier),
  );
}

const memberRows = computed<MemberRow[]>(() => {
  const chat = props.chat;
  const account = props.account;
  if (!chat || chat.chatType !== "group") return [];
  const rows = chat.members.map((identifier) => {
    const isSelf =
      account !== null &&
      (identifier === account.number ||
        (account.uuid !== null && identifier === account.uuid));
    const profile = findMemberProfile(chat.accountId, identifier);
    const name = isSelf
      ? "You"
      : profile?.name?.trim() ||
        profile?.profileName?.trim() ||
        profile?.number?.trim() ||
        identifier;
    const secondary = isSelf
      ? account?.name?.trim() || account?.number || null
      : profile?.number?.trim() && profile.number.trim() !== name
        ? profile.number.trim()
        : profile?.uuid?.trim() &&
            profile.uuid !== identifier &&
            profile.uuid !== name
          ? profile.uuid
          : profile?.identifier &&
              profile.identifier !== identifier &&
              profile.identifier !== name
            ? profile.identifier
            : null;
    return {
      identifier,
      name,
      secondary,
      avatar: profile?.avatar?.trim() || null,
      isSelf,
    };
  });
  return rows.sort(
    (a, b) =>
      Number(b.isSelf) - Number(a.isSelf) ||
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
});

const visibleMembers = computed(() =>
  showAllMembers.value
    ? memberRows.value
    : memberRows.value.slice(0, DEFAULT_MEMBER_LIMIT),
);

watch(
  () => [props.open, props.chat?.id ?? null] as const,
  () => {
    showAllMembers.value = false;
  },
);

function onExpirationChange(event: Event): void {
  const select = event.target as HTMLSelectElement;
  if (select.value === "unknown") return;
  const seconds = Number(select.value);
  if (!Number.isFinite(seconds)) return;
  select.value = expirationValue.value;
  emit("updateExpiration", Math.max(0, Math.trunc(seconds)));
}
</script>

<template>
  <BaseModal :open="open" @close="emit('close')">
    <h2 class="text-base font-semibold">Chat settings</h2>

    <div v-if="chat" class="flex flex-col gap-3">
      <section :class="sectionCardClass">
        <h3
          class="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
        >
          Info
        </h3>
        <dl class="flex flex-col gap-1.5 text-xs">
          <div class="flex items-start justify-between gap-3">
            <dt class="shrink-0 text-slate-500 dark:text-slate-400">Type</dt>
            <dd class="truncate text-right font-medium">
              {{ chat.chatType === "group" ? "Group" : "Direct chat" }}
            </dd>
          </div>
          <div class="flex items-start justify-between gap-3">
            <dt class="shrink-0 text-slate-500 dark:text-slate-400">
              Identifier
            </dt>
            <dd class="break-all text-right font-medium">
              {{ chat.identifier }}
            </dd>
          </div>
          <div class="flex items-start justify-between gap-3">
            <dt class="shrink-0 text-slate-500 dark:text-slate-400">
              Last updated
            </dt>
            <dd class="truncate text-right font-medium">
              {{ formatTime(chat.updatedAt) || "—" }}
            </dd>
          </div>
        </dl>
        <p
          v-if="removedFromGroup"
          class="mt-2 text-[10px] leading-relaxed text-red-600 dark:text-red-400"
        >
          You were removed from this group. Messaging and settings are
          disabled.
        </p>
      </section>

      <section :class="sectionCardClass">
        <h3
          class="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
        >
          Disappearing messages
        </h3>
        <select
          :value="expirationValue"
          aria-label="Disappearing messages"
          :class="[
            inputClass,
            'cursor-pointer disabled:cursor-not-allowed disabled:opacity-50',
          ]"
          :disabled="expirationDisabled"
          @change="onExpirationChange"
        >
          <option v-if="chat.expirationTime === null" value="unknown" disabled>
            {{ disappearingTimeLabel(null) }}
          </option>
          <option
            v-for="option in expirationOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </option>
        </select>
        <p class="mt-2 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
          Changing this updates the disappearing-message timer for the whole
          chat.
        </p>
      </section>

      <section v-if="chat.chatType === 'group'" :class="sectionCardClass">
        <div class="mb-2 flex items-center justify-between gap-2">
          <h3 class="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Members
          </h3>
          <span class="text-[10px] text-slate-500 dark:text-slate-400">
            {{ memberRows.length }}
          </span>
        </div>
        <p
          v-if="memberRows.length === 0"
          class="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400"
        >
          No group members reported.
        </p>
        <ul v-else class="flex flex-col gap-1.5">
          <li
            v-for="member in visibleMembers"
            :key="member.identifier"
            class="border border-slate-200 bg-white px-2 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900"
          >
            <div class="flex items-center gap-2">
              <img
                v-if="member.avatar"
                :src="member.avatar"
                alt=""
                class="h-7 w-7 shrink-0 rounded-full object-cover"
              />
              <span
                v-else
                class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                {{ initials(member.name) }}
              </span>
              <div class="min-w-0">
                <div class="truncate font-medium text-slate-900 dark:text-slate-100">
                  {{ member.name }}
                </div>
                <div
                  v-if="member.secondary"
                  class="truncate text-[10px] text-slate-500 dark:text-slate-400"
                >
                  {{ member.secondary }}
                </div>
              </div>
            </div>
          </li>
        </ul>
        <button
          v-if="memberRows.length > DEFAULT_MEMBER_LIMIT"
          type="button"
          :class="[compactButtonClass, 'mt-2 w-full']"
          @click="showAllMembers = !showAllMembers"
        >
          {{
            showAllMembers
              ? "Show less"
              : `Show all (${memberRows.length})`
          }}
        </button>
      </section>
    </div>
    <p v-else class="text-xs text-slate-500 dark:text-slate-400">
      No chat selected.
    </p>
  </BaseModal>
</template>
