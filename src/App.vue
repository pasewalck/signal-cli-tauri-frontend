<script setup lang="ts">
import { ref } from "vue";
import AccountsPane from "./components/AccountsPane.vue";
import ChatsPane from "./components/ChatsPane.vue";
import MessagesPane from "./components/MessagesPane.vue";
import RegisterModal from "./components/RegisterModal.vue";
import WarningModal from "./components/WarningModal.vue";
import SettingsModal from "./components/SettingsModal.vue";
import ChatSettingsModal from "./components/ChatSettingsModal.vue";
import { useSignalHub } from "./composables/useSignalHub";

const accountsCollapsed = ref(false);
const ERROR_PREVIEW_LENGTH = 200;
const copiedErrorIndex = ref<number | null>(null);
let copiedErrorTimer: number | undefined;

const {
  config,
  activePopup,
  openPopup,
  closePopup,
  accounts,
  chats,
  messages,
  profiles,
  connectionStatus,
  apiStatus,
  selectedAccountId,
  selectedChatId,
  hasOlderMessages,
  loadingOlderMessages,
  loading,
  errors,
  removeError,
  messageInput,
  sending,
  expirationUpdating,
  selectedAccount,
  selectedChat,
  chatSearch,
  hasMoreChats,
  loadingMoreChats,
  selectAccount,
  selectChat,
  loadMoreChats,
  loadOlderMessages,
  handleConfigSaved,
  handleRegistered,
  handleAccountUpdated,
  removeAccount,
  deleteHistory,
  sendCurrent,
  updateChatExpiration,
} = useSignalHub();

function visibleError(message: string): string {
  return message.length > ERROR_PREVIEW_LENGTH
    ? `${message.slice(0, ERROR_PREVIEW_LENGTH)}…`
    : message;
}

async function copyError(index: number): Promise<void> {
  const message = errors.value[index];
  if (!message) return;
  try {
    await navigator.clipboard.writeText(message);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = message;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
  copiedErrorIndex.value = index;
  if (copiedErrorTimer !== undefined) window.clearTimeout(copiedErrorTimer);
  copiedErrorTimer = window.setTimeout(() => {
    copiedErrorIndex.value = null;
    copiedErrorTimer = undefined;
  }, 1500);
}

function openRegisterPopup(): void {
  if (apiStatus.value !== "online") return;
  openPopup("register");
}

function confirmRemoveAccount(accountId: number): void {
  const account = accounts.value.find((item) => item.id === accountId);
  if (!account) return;
  const label = account.name?.trim() || account.number;
  if (
    !window.confirm(
      `Delist ${label}? This deletes its chats, messages, and profiles from this app.`,
    )
  ) {
    return;
  }
  void removeAccount(accountId);
}
</script>

<template>
  <div
    class="flex h-full flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
  >
    <div
      v-if="errors.length > 0"
      class="flex flex-col gap-1.5 bg-red-50 px-4 py-2 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-300"
    >
      <div
        v-for="(item, index) in errors"
        :key="`${index}-${item}`"
        class="flex items-center justify-between gap-4"
      >
        <span class="min-w-0 flex-1 truncate" :title="item">
          {{ visibleError(item) }}
        </span>
        <div class="flex shrink-0 items-center gap-3">
          <button
            type="button"
            class="cursor-pointer font-medium underline"
            @click="copyError(index)"
          >
            {{ copiedErrorIndex === index ? "Copied" : "Copy" }}
          </button>
          <button
            type="button"
            class="cursor-pointer font-medium underline"
            @click="removeError(index)"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>

    <div
      class="grid min-h-0 flex-1"
      :class="
        accountsCollapsed
          ? 'grid-cols-[56px_270px_1fr]'
          : 'grid-cols-[300px_270px_1fr]'
      "
    >
      <AccountsPane
        :accounts="accounts"
        :selected-account-id="selectedAccountId"
        :selected-account="selectedAccount"
        :loading="loading"
        :statuses="connectionStatus"
        :config="config"
        :collapsed="accountsCollapsed"
        :selected-chat="selectedChat"
        :api-online="apiStatus === 'online'"
        @select="selectAccount"
        @remove="confirmRemoveAccount"
        @account-updated="handleAccountUpdated"
        @toggle-collapsed="accountsCollapsed = !accountsCollapsed"
        @open-settings="openPopup('settings')"
        @open-register="openRegisterPopup"
        @delete-history="deleteHistory"
      />
      <ChatsPane
        v-model:search="chatSearch"
        :chats="chats"
        :selected-chat-id="selectedChatId"
        :profiles="profiles"
        :has-more="hasMoreChats"
        :loading-more="loadingMoreChats"
        @select="selectChat"
        @load-more="loadMoreChats"
      />
      <MessagesPane
        v-model="messageInput"
        :chat="selectedChat"
        :messages="messages"
        :profiles="profiles"
        :sending="sending"
        :has-older="hasOlderMessages"
        :loading-older="loadingOlderMessages"
        :config="config"
        :api-online="apiStatus === 'online'"
        @send="sendCurrent"
        @load-older="loadOlderMessages"
        @open-settings="openPopup('chat-settings')"
      />
    </div>

    <SettingsModal
      :open="activePopup === 'settings'"
      :config="config"
      :can-close="Boolean(config)"
      @close="closePopup('settings')"
      @saved="handleConfigSaved"
    />
    <ChatSettingsModal
      :open="activePopup === 'chat-settings'"
      :chat="selectedChat"
      :account="selectedAccount"
      :profiles="profiles"
      :api-online="apiStatus === 'online'"
      :expiration-updating="expirationUpdating"
      @close="closePopup('chat-settings')"
      @update-expiration="updateChatExpiration"
    />
    <RegisterModal
      :open="activePopup === 'register'"
      :config="config"
      @close="closePopup('register')"
      @registered="handleRegistered"
    />
    <WarningModal
      :open="activePopup === 'warning'"
      @close="closePopup('warning')"
    />
  </div>
</template>
