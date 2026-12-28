<script setup lang="ts">
import { ref } from "vue";
import BaseModal from "./BaseModal.vue";
import ModalActions from "./ModalActions.vue";
import { useModalForm } from "../composables/useModalForm";
import { setAccountKind } from "../lib/db";
import type { Account, AccountKind } from "../lib/types";
import {
  btnPrimary,
  btnSecondary,
  errorBoxClass,
  inputClass,
  labelClass,
  noteClass,
} from "../lib/ui";

const props = defineProps<{
  open: boolean;
  account: Account | null;
}>();

const emit = defineEmits<{
  close: [];
  updated: [account: Account];
}>();

const kind = ref<AccountKind>("unknown");

const { busy, error, run } = useModalForm({
  open: () => props.open,
  reset: () => {
    kind.value = props.account?.kind ?? "unknown";
  },
});

async function submit(): Promise<void> {
  const account = props.account;
  if (!account) return;
  await run(async () => {
    const updated = await setAccountKind(account.id, kind.value);
    emit("updated", updated);
  });
}
</script>

<template>
  <BaseModal :open="open" @close="emit('close')">
    <h2 class="text-base font-semibold">Change account type</h2>
    <p :class="noteClass">
      Set whether this Signal CLI account is the primary account or a linked
      device for
      <strong>{{ account?.number }}</strong>.
    </p>
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <label :class="labelClass">
        Account type
        <select v-model="kind" :class="inputClass">
          <option value="primary">Primary account</option>
          <option value="linked">Linked device</option>
          <option value="unknown">Unknown</option>
        </select>
      </label>
      <p v-if="error" :class="errorBoxClass">{{ error }}</p>
      <ModalActions>
        <button type="button" :class="btnSecondary" @click="emit('close')">
          Cancel
        </button>
        <button type="submit" :class="btnPrimary" :disabled="busy || !account">
          {{ busy ? "Saving…" : "Save" }}
        </button>
      </ModalActions>
    </form>
  </BaseModal>
</template>
