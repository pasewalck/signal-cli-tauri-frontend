<script setup lang="ts">
import { ref } from "vue";
import BaseModal from "./BaseModal.vue";
import ModalActions from "./ModalActions.vue";
import { useModalForm } from "../composables/useModalForm";
import { setAccountKind } from "../lib/db";
import { requireSignalConfig } from "../lib/store";
import { SignalApiClient } from "../lib/signalApi";
import type { SignalConfig } from "../lib/store";
import type { Account } from "../lib/types";
import {
  btnPrimary,
  btnSecondary,
  errorBoxClass,
  inputClass,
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
  linked: [account: Account];
}>();

const uri = ref("");

const { busy, error, run } = useModalForm({
  open: () => props.open,
  reset: () => {
    uri.value = "";
  },
});

async function submit(): Promise<void> {
  await run(async () => {
    const account = props.account;
    if (!account) throw new Error(CONFIG_REQUIRED_MESSAGE);
    const trimmed = uri.value.trim();
    if (!trimmed) throw new Error("Device link URI is required.");

    const config = requireSignalConfig(props.config);
    await new SignalApiClient(config).addDevice(account.number, trimmed);
    const updated =
      account.kind === "primary"
        ? account
        : await setAccountKind(account.id, "primary");
    emit("linked", updated);
  });
}
</script>

<template>
  <BaseModal :open="open" @close="emit('close')">
    <h2 class="text-base font-semibold">Add device</h2>
    <p :class="noteClass">
      Add another device to
      <strong>{{ account?.name?.trim() || account?.number }}</strong>. Only
      works when this account is the primary device. Paste the device link URI
      (<code>sgnl://linkdevice?…</code>) shown by the new device.
    </p>
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <textarea
        v-model="uri"
        rows="3"
        placeholder="sgnl://linkdevice?uuid=…&key=…"
        :class="inputClass"
      ></textarea>
      <p v-if="error" :class="errorBoxClass">{{ error }}</p>
      <ModalActions>
        <button type="button" :class="btnSecondary" @click="emit('close')">
          Cancel
        </button>
        <button
          type="submit"
          :class="btnPrimary"
          :disabled="busy || !uri.trim()"
        >
          {{ busy ? "Adding…" : "Add device" }}
        </button>
      </ModalActions>
    </form>
  </BaseModal>
</template>
