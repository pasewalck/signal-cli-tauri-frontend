<script setup lang="ts">
import BaseModal from "./BaseModal.vue";
import ModalActions from "./ModalActions.vue";
import type { Account, Chat, HistoryScope } from "../lib/types";
import { btnSecondary, dangerButtonClass, noteClass } from "../lib/ui";

defineProps<{
  open: boolean;
  selectedChat: Chat | null;
  selectedAccount: Account | null;
}>();

const emit = defineEmits<{
  close: [];
  confirm: [scope: HistoryScope];
}>();

function choose(scope: HistoryScope): void {
  emit("confirm", scope);
  emit("close");
}
</script>

<template>
  <BaseModal :open="open" @close="emit('close')">
    <h2 class="text-base font-semibold">Delete message history</h2>
    <p :class="noteClass">
      Choose which message history to permanently delete. This cannot be undone.
    </p>
    <ModalActions>
      <button type="button" :class="btnSecondary" @click="emit('close')">
        Cancel
      </button>
      <button
        type="button"
        :class="btnSecondary"
        :disabled="!selectedChat"
        @click="choose('chat')"
      >
        Current chat
      </button>
      <button
        type="button"
        :class="btnSecondary"
        :disabled="!selectedAccount"
        @click="choose('account')"
      >
        Current account
      </button>
      <button
        type="button"
        :class="[
          dangerButtonClass,
          'inline-flex items-center justify-center px-3.5 py-2 text-sm',
        ]"
        @click="choose('all')"
      >
        All
      </button>
    </ModalActions>
  </BaseModal>
</template>
