<script setup lang="ts">
import { ref } from "vue";
import BaseModal from "./BaseModal.vue";
import ModalActions from "./ModalActions.vue";
import { useModalForm } from "../composables/useModalForm";
import { updateAccountProfile } from "../lib/db";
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

const name = ref("");
const about = ref("");

const { busy, error, run } = useModalForm({
  open: () => props.open,
  reset: () => {
    name.value = props.account?.name ?? "";
    about.value = props.account?.about ?? "";
  },
});

async function submit(): Promise<void> {
  await run(async () => {
    const account = props.account;
    if (!account) throw new Error(CONFIG_REQUIRED_MESSAGE);
    const trimmedName = name.value.trim();
    if (!trimmedName) throw new Error("Profile name is required.");
    const trimmedAbout = about.value.trim();
    const config = requireSignalConfig(props.config);

    await new SignalApiClient(config).updateProfile(
      account.number,
      trimmedName,
      trimmedAbout,
    );
    const updated = await updateAccountProfile(
      account.id,
      trimmedName,
      trimmedAbout || null,
    );
    emit("updated", updated);
  });
}
</script>

<template>
  <BaseModal :open="open" @close="emit('close')">
    <h2 class="text-base font-semibold">Update profile</h2>
    <p :class="noteClass">
      Update the profile shown to other Signal users for
      <strong>{{ account?.number }}</strong>.
    </p>
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <label :class="labelClass">
        Profile name
        <input
          v-model="name"
          placeholder="Your Signal profile name"
          :class="inputClass"
        />
      </label>
      <label :class="labelClass">
        About
        <textarea
          v-model="about"
          rows="3"
          placeholder="About text"
          :class="inputClass"
        ></textarea>
      </label>
      <p v-if="error" :class="errorBoxClass">{{ error }}</p>
      <ModalActions>
        <button type="button" :class="btnSecondary" @click="emit('close')">
          Cancel
        </button>
        <button
          type="submit"
          :class="btnPrimary"
          :disabled="busy || !name.trim()"
        >
          {{ busy ? "Saving…" : "Save" }}
        </button>
      </ModalActions>
    </form>
  </BaseModal>
</template>
