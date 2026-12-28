<script setup lang="ts">
import { ref } from "vue";
import BaseModal from "./BaseModal.vue";
import ModalActions from "./ModalActions.vue";
import { useModalForm } from "../composables/useModalForm";
import { updateAccountUsername } from "../lib/db";
import { requireSignalConfig } from "../lib/store";
import { SignalApiClient } from "../lib/signalApi";
import type { SignalConfig } from "../lib/store";
import type { Account } from "../lib/types";
import {
  btnPrimary,
  btnSecondary,
  errorBoxClass,
  inputClass,
  labelClass,
  noteClass,
} from "../lib/ui";
import { CONFIG_REQUIRED_MESSAGE } from "../lib/utils";

const props = defineProps<{
  open: boolean;
  account: Account | null;
  config: SignalConfig | null;
}>();

const emit = defineEmits<{
  close: [];
  updated: [account: Account];
}>();

const username = ref("");

const { busy, error, run } = useModalForm({
  open: () => props.open,
  reset: () => {
    username.value = props.account?.username ?? "";
  },
});

async function submit(): Promise<void> {
  await run(async () => {
    const account = props.account;
    if (!account) throw new Error(CONFIG_REQUIRED_MESSAGE);
    const trimmed = username.value.trim();
    if (!trimmed) throw new Error("Username is required.");
    const config = requireSignalConfig(props.config);

    const result = await new SignalApiClient(config).setUsername(
      account.number,
      trimmed,
    );
    const updated = await updateAccountUsername(account.id, result.username);
    emit("updated", updated);
  });
}
</script>

<template>
  <BaseModal :open="open" @close="emit('close')">
    <h2 class="text-base font-semibold">
      {{ account?.username ? "Change username" : "Set username" }}
    </h2>
    <p :class="noteClass">
      Choose a Signal username for <strong>{{ account?.number }}</strong>. You
      can enter a nickname or a full username with discriminator.
    </p>
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <label :class="labelClass">
        Username
        <input
          v-model="username"
          placeholder="nickname or nickname.123"
          autocomplete="off"
          :class="inputClass"
        />
      </label>
      <p v-if="error" :class="errorBoxClass">{{ error }}</p>
      <ModalActions>
        <button type="button" :class="btnSecondary" @click="emit('close')">
          Cancel
        </button>
        <button
          type="submit"
          :class="btnPrimary"
          :disabled="busy || !username.trim()"
        >
          {{ busy ? "Saving…" : "Save" }}
        </button>
      </ModalActions>
    </form>
  </BaseModal>
</template>
