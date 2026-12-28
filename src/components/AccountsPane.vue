<script setup lang="ts">
import { watch } from "vue";
import AccountSettingsModal from "./AccountSettingsModal.vue";
import AppIcon from "./AppIcon.vue";
import DeleteHistoryModal from "./DeleteHistoryModal.vue";
import StatusDot from "./StatusDot.vue";
import UnreadBadge from "./UnreadBadge.vue";
import type { SignalConfig } from "../lib/store";
import type {
  Account,
  Chat,
  HistoryScope,
  ListenerStatus,
} from "../lib/types";
import { iconButtonClass } from "../lib/ui";
import { usePopupQueue } from "../composables/usePopupQueue";
import { initials } from "../lib/utils";

const props = defineProps<{
  accounts: Account[];
  selectedAccountId: number | null;
  selectedAccount: Account | null;
  loading: boolean;
  statuses: Record<string, ListenerStatus>;
  config: SignalConfig | null;
  collapsed: boolean;
  selectedChat: Chat | null;
  apiOnline: boolean;
}>();

const emit = defineEmits<{
  select: [accountId: number];
  remove: [accountId: number];
  accountUpdated: [account: Account];
  toggleCollapsed: [];
  openSettings: [];
  openRegister: [];
  deleteHistory: [scope: HistoryScope];
}>();

const { active: activePopup, open: openPopup, close: closePopup } =
  usePopupQueue();


function openAccountSettings(): void {
  if (!props.apiOnline || !props.selectedAccount) return;
  openPopup("account-settings");
}

function openRegister(): void {
  if (!props.apiOnline || !props.config) return;
  emit("openRegister");
}

function handleDeleteHistory(scope: HistoryScope): void {
  closePopup("delete-history");
  emit("deleteHistory", scope);
}

function statusFor(accountNumber: string): ListenerStatus {
  return (
    props.statuses[accountNumber] ?? {
      accountNumber,
      status: "disconnected",
    }
  );
}

function handleRemoveAccount(accountId: number): void {
  closePopup("account-settings");
  emit("remove", accountId);
}

watch(
  () => props.selectedAccountId,
  () => {
    if (activePopup.value === "account-settings") {
      closePopup("account-settings");
    }
  },
);

watch(
  () => props.collapsed,
  () => {
    if (activePopup.value === "account-settings") {
      closePopup("account-settings");
    }
  },
);
</script>

<template>
  <aside class="flex min-h-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
    <div
      class="flex items-center"
      :class="
        collapsed ? 'justify-center px-1 py-2' : 'justify-between px-3.5 py-3'
      "
    >
      <span
        v-if="!collapsed"
        class="text-[11px] font-bold text-slate-500 dark:text-slate-400"
      >
        Accounts
      </span>
      <button
        type="button"
        class="grid h-7 w-7 cursor-pointer place-items-center text-sm text-slate-500 transition hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        :title="collapsed ? 'Expand accounts' : 'Collapse accounts'"
        @click="emit('toggleCollapsed')"
      >
        {{ collapsed ? "»" : "«" }}
      </button>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <template v-if="!collapsed">
        <p v-if="loading" class="p-4 text-xs leading-relaxed text-slate-500">
          Loading…
        </p>
        <p
          v-else-if="accounts.length === 0"
          class="p-4 text-xs leading-relaxed text-slate-500"
        >
          No accounts yet. Register a number, link this CLI as a device, or add
          an existing one.
        </p>
        <div v-else class="flex flex-col gap-1 p-2">
          <div
            v-for="account in accounts"
            :key="account.id"
            class="relative flex items-center rounded border border-slate-200 transition hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800/70"
            :class="
              account.id === selectedAccountId
                ? 'bg-slate-100 dark:bg-slate-800/70'
                : ''
            "
          >
            <button
              class="flex min-w-0 flex-1 cursor-pointer items-center rounded px-2.5 py-2 pr-6 text-left"
              @click="emit('select', account.id)"
            >
              <span class="flex min-w-0 flex-1 flex-col">
                <strong class="truncate text-sm font-medium">
                  {{ account.name?.trim() || account.number }}
                </strong>
                <small
                  v-if="account.name"
                  class="truncate text-[11px] text-slate-500 dark:text-slate-400"
                >
                  {{ account.number }}
                </small>
              </span>
            </button>
            <UnreadBadge :count="account.unreadCount" />
            <StatusDot
              :status="statusFor(account.number).status"
              :title="
                statusFor(account.number).error ||
                statusFor(account.number).status
              "
            />
          </div>
        </div>
      </template>

      <div v-else class="flex flex-col items-center gap-1.5 p-2">
        <button
          v-for="account in accounts"
          :key="account.id"
          class="relative grid h-9 w-9 cursor-pointer place-items-center rounded border border-slate-200 text-xs font-semibold transition dark:border-slate-700"
          :class="
            account.id === selectedAccountId
              ? 'bg-slate-100 text-slate-900 dark:bg-slate-800/70 dark:text-slate-100'
              : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/40'
          "
          :title="account.name?.trim() || account.number"
          @click="emit('select', account.id)"
        >
          {{ initials(account.name?.trim() || account.number) }}
          <StatusDot
            compact
            :status="statusFor(account.number).status"
            :title="
              statusFor(account.number).error ||
              statusFor(account.number).status
            "
          />
          <UnreadBadge :count="account.unreadCount" compact />
        </button>
      </div>
    </div>

    <div
      class="flex gap-1.5 p-2"
      :class="collapsed ? 'flex-col items-center' : 'flex-row'"
    >
      <button
        type="button"
        :class="[iconButtonClass, collapsed ? '' : 'flex-1']"
        :title="apiOnline ? 'Account settings' : 'Signal API is offline'"
        :disabled="!selectedAccount || !apiOnline"
        @click="openAccountSettings"
      >
        <AppIcon name="user" class="h-4 w-4" />
      </button>
      <button
        type="button"
        :class="[iconButtonClass, collapsed ? '' : 'flex-1']"
        title="Settings"
        @click="emit('openSettings')"
      >
        <AppIcon name="settings" class="h-4 w-4" />
      </button>
      <button
        type="button"
        :class="[iconButtonClass, collapsed ? '' : 'flex-1']"
        :title="apiOnline ? 'Add account' : 'Signal API is offline'"
        :disabled="!config || !apiOnline"
        @click="openRegister"
      >
        <AppIcon name="user-plus" class="h-4 w-4" />
      </button>
      <button
        type="button"
        :class="[iconButtonClass, collapsed ? '' : 'flex-1']"
        title="Delete message history"
        @click="openPopup('delete-history')"
      >
        <AppIcon name="fire" class="h-4 w-4" />
      </button>
    </div>

    <AccountSettingsModal
      :open="activePopup === 'account-settings'"
      :account="selectedAccount"
      :config="config"
      @close="closePopup('account-settings')"
      @account-updated="emit('accountUpdated', $event)"
      @remove="handleRemoveAccount"
    />
    <DeleteHistoryModal
      :open="activePopup === 'delete-history'"
      :selected-chat="selectedChat"
      :selected-account="selectedAccount"
      @close="closePopup('delete-history')"
      @confirm="handleDeleteHistory"
    />
  </aside>
</template>
