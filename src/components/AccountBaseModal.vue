<script setup lang="ts">
import BaseModal from "./BaseModal.vue";
import AppIcon from "./AppIcon.vue";
import type { SignalDevice } from "../lib/signalApi";
import type { Account, AccountKind } from "../lib/types";
import {
  compactButtonClass,
  compactDangerButtonClass,
  dangerButtonClass,
  dangerTextClass,
  sectionCardClass,
  smallIconButtonClass,
  successBoxClass,
} from "../lib/ui";
import { formatTime } from "../lib/utils";

defineProps<{
  open: boolean;
  account: Account | null;
  devices: SignalDevice[];
  devicesLoading: boolean;
  devicesError: string | null;
  addDeviceSuccess: string | null;
  usernameError: string | null;
  removingUsername: boolean;
}>();

const emit = defineEmits<{
  close: [];
  remove: [accountId: number];
  updateProfile: [];
  username: [];
  removeUsername: [];
  accountType: [];
  refreshDevices: [];
  addDevice: [];
}>();

function kindLabel(kind: AccountKind): string {
  switch (kind) {
    case "primary":
      return "Primary account";
    case "linked":
      return "Linked device";
    default:
      return "Account type unknown";
  }
}
</script>

<template>
  <BaseModal :open="open" @close="emit('close')">
    <h2 class="text-base font-semibold">Account settings</h2>

    <div v-if="account" class="flex flex-col gap-3">
      <section :class="sectionCardClass">
        <h3
          class="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
        >
          Info
        </h3>
        <dl class="flex flex-col gap-1.5 text-xs">
          <div class="flex items-start justify-between gap-3">
            <dt class="shrink-0 text-slate-500 dark:text-slate-400">Name</dt>
            <dd class="truncate text-right font-medium">
              {{ account.name?.trim() || "—" }}
            </dd>
          </div>
          <div class="flex items-start justify-between gap-3">
            <dt class="shrink-0 text-slate-500 dark:text-slate-400">Number</dt>
            <dd class="truncate text-right font-medium">
              {{ account.number }}
            </dd>
          </div>
          <div
            v-if="account.uuid"
            class="flex items-start justify-between gap-3"
          >
            <dt class="shrink-0 text-slate-500 dark:text-slate-400">ACI</dt>
            <dd class="truncate text-right font-medium">{{ account.uuid }}</dd>
          </div>
        </dl>
      </section>

      <section :class="sectionCardClass">
        <h3
          class="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
        >
          Profile and type
        </h3>
        <div class="flex flex-col gap-2.5">
          <div class="flex items-start justify-between gap-3 pb-2.5">
            <div class="min-w-0">
              <div class="text-[11px] text-slate-500 dark:text-slate-400">
                Profile
              </div>
              <div class="truncate text-sm font-medium">
                {{ account.name?.trim() || "Not set" }}
              </div>
              <div
                v-if="account.about"
                class="truncate text-[11px] text-slate-500 dark:text-slate-400"
              >
                {{ account.about }}
              </div>
            </div>
            <button
              type="button"
              :class="compactButtonClass"
              @click="emit('updateProfile')"
            >
              Update profile
            </button>
          </div>
          <div class="flex flex-col gap-1.5 pb-2.5">
            <div class="flex items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="text-[11px] text-slate-500 dark:text-slate-400">
                  Username
                </div>
                <div class="truncate text-sm font-medium">
                  {{ account.username || "Not set" }}
                </div>
              </div>
              <div class="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  :class="compactButtonClass"
                  @click="emit('username')"
                >
                  {{ account.username ? "Change" : "Set" }}
                </button>
                <button
                  v-if="account.username"
                  type="button"
                  :class="compactDangerButtonClass"
                  :disabled="removingUsername"
                  @click="emit('removeUsername')"
                >
                  {{ removingUsername ? "Removing…" : "Remove" }}
                </button>
              </div>
            </div>
            <p
              v-if="usernameError"
              :class="['text-[10px] leading-relaxed', dangerTextClass]"
            >
              {{ usernameError }}
            </p>
          </div>
          <div class="flex items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="text-[11px] text-slate-500 dark:text-slate-400">
                Account type
              </div>
              <div class="truncate text-sm font-medium">
                {{ kindLabel(account.kind) }}
              </div>
            </div>
            <button
              type="button"
              :class="compactButtonClass"
              @click="emit('accountType')"
            >
              Change
            </button>
          </div>
        </div>
      </section>

      <section :class="sectionCardClass">
        <div class="mb-2 flex items-center justify-between gap-2">
          <h3 class="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Devices
          </h3>
          <div
            v-if="account.kind === 'primary'"
            class="flex items-center gap-1.5"
          >
            <button
              type="button"
              :class="smallIconButtonClass"
              title="Refresh devices"
              :disabled="devicesLoading"
              @click="emit('refreshDevices')"
            >
              <AppIcon name="rotate-left" class="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              title="Add device"
              @click="emit('addDevice')"
            >
              <AppIcon name="plus-circle" class="h-3.5 w-3.5" />
              Add device
            </button>
          </div>
        </div>

        <p
          v-if="account.kind !== 'primary'"
          class="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400"
        >
          Device management is only available for primary accounts.
        </p>
        <template v-else>
          <p
            v-if="devicesError"
            class="text-[10px] leading-relaxed text-amber-700 dark:text-amber-300"
          >
            {{ devicesError }}
          </p>
          <p
            v-else-if="!devicesLoading && devices.length === 0"
            class="text-[10px] text-slate-500 dark:text-slate-400"
          >
            No linked devices reported.
          </p>
          <ul class="flex flex-col gap-1.5">
            <li
              v-for="device in devices"
              :key="device.id"
              class="border border-slate-200 bg-white px-2 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900"
            >
              <div class="flex justify-between gap-2">
                <strong class="truncate">{{
                  device.name || "Unnamed device"
                }}</strong>
                <span class="shrink-0 text-slate-500 dark:text-slate-400"
                  >#{{ device.id }}</span
                >
              </div>
              <div
                v-if="device.last_seen_timestamp"
                class="text-[10px] text-slate-500 dark:text-slate-400"
              >
                Last seen {{ formatTime(device.last_seen_timestamp) }}
              </div>
            </li>
          </ul>
        </template>
        <p v-if="addDeviceSuccess" :class="['mt-2', successBoxClass]">
          {{ addDeviceSuccess }}
        </p>
      </section>

      <button
        type="button"
        :class="[dangerButtonClass, 'w-full px-3 py-2 text-xs']"
        @click="emit('remove', account.id)"
      >
        Delist account
      </button>
    </div>
    <p v-else class="text-xs text-slate-500 dark:text-slate-400">
      No account selected.
    </p>
  </BaseModal>
</template>
