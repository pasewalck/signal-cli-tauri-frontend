<script setup lang="ts">
import { ref } from "vue";
import BaseModal from "./BaseModal.vue";
import LinkDeviceForm from "./LinkDeviceForm.vue";
import ModalActions from "./ModalActions.vue";
import { useModalForm } from "../composables/useModalForm";
import { addAccount } from "../lib/db";
import { SignalApiClient } from "../lib/signalApi";
import { requireSignalConfig, type SignalConfig } from "../lib/store";
import type { Account } from "../lib/types";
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
  config: SignalConfig | null;
}>();

const emit = defineEmits<{
  close: [];
  registered: [account: Account];
}>();

const mode = ref<"register" | "link">("register");
const step = ref<1 | 2 | 3>(1);
const number = ref("");
const captcha = ref("");
const useVoice = ref(false);
const code = ref("");
const pin = ref("");

const { busy, error, run } = useModalForm({
  open: () => props.open,
  reset: () => {
    mode.value = "register";
    step.value = 1;
    number.value = "";
    captcha.value = "";
    useVoice.value = false;
    code.value = "";
    pin.value = "";
  },
});

async function submitNumber() {
  await run(async () => {
    const trimmed = number.value.trim();
    if (!trimmed) {
      throw new Error(
        "Enter a phone number in international format (e.g. +15551234567).",
      );
    }
    const client = new SignalApiClient(requireSignalConfig(props.config));
    const result = await client.checkRegisteredNumber(trimmed);
    if (result.exists) {
      const account = await addAccount(
        trimmed,
        undefined,
        result.aci ?? undefined,
      );
      emit("registered", account);
      return;
    }
    step.value = 2;
  });
}

async function requestCode() {
  await run(async () => {
    const client = new SignalApiClient(requireSignalConfig(props.config));
    await client.registerNumber(
      number.value.trim(),
      captcha.value.trim() || undefined,
      useVoice.value,
    );
    step.value = 3;
  });
}

async function verify() {
  await run(async () => {
    if (!code.value.trim()) {
      throw new Error("Enter the verification code.");
    }
    const client = new SignalApiClient(requireSignalConfig(props.config));
    const trimmedNumber = number.value.trim();
    await client.verifyNumber(
      trimmedNumber,
      code.value.trim(),
      pin.value.trim() || undefined,
    );
    let aci: string | undefined;
    try {
      const result = await client.checkRegisteredNumber(trimmedNumber);
      if (result.exists && result.aci) aci = result.aci;
    } catch {
      // The accounts endpoint may be restricted; verification still succeeded.
    }
    const account = await addAccount(trimmedNumber, undefined, aci, "primary");
    emit("registered", account);
  });
}
</script>

<template>
  <BaseModal :open="open" @close="emit('close')">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-base font-semibold">Add Signal account</h2>
      <div class="flex gap-1 bg-slate-100 p-1 text-xs dark:bg-slate-800">
        <button
          type="button"
          class="cursor-pointer px-2 py-1 font-medium transition"
          :class="
            mode === 'register'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
              : 'text-slate-500 dark:text-slate-400'
          "
          @click="mode = 'register'"
        >
          Register / Add
        </button>
        <button
          type="button"
          class="cursor-pointer px-2 py-1 font-medium transition"
          :class="
            mode === 'link'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
              : 'text-slate-500 dark:text-slate-400'
          "
          @click="mode = 'link'"
        >
          Link as device
        </button>
      </div>
    </div>

    <LinkDeviceForm
      v-if="mode === 'link'"
      :config="config"
      @linked="emit('registered', $event)"
    />

    <form
      v-else-if="step === 1"
      class="flex flex-col gap-4"
      @submit.prevent="submitNumber"
    >
      <p :class="noteClass">
        Step 1 of 3 — enter a phone number. If it already exists in signal-cli
        it will be added; otherwise you will continue with registration.
      </p>
      <label :class="labelClass">
        Phone number
        <input
          v-model="number"
          placeholder="+15551234567"
          autocomplete="off"
          :class="inputClass"
        />
      </label>
      <p v-if="error" :class="errorBoxClass">{{ error }}</p>
      <ModalActions>
        <button type="button" :class="btnSecondary" @click="emit('close')">
          Cancel
        </button>
        <button type="submit" :class="btnPrimary" :disabled="busy">
          {{ busy ? "Checking…" : "Continue" }}
        </button>
      </ModalActions>
    </form>

    <form
      v-else-if="step === 2"
      class="flex flex-col gap-4"
      @submit.prevent="requestCode"
    >
      <p :class="noteClass">
        Step 2 of 3 — request a verification code for
        <strong>{{ number }}</strong>.
      </p>
      <label :class="labelClass">
        Captcha token (if required)
        <textarea
          v-model="captcha"
          rows="2"
          placeholder="signal-hcaptcha-…"
          :class="inputClass"
        />
      </label>
      <label
        class="flex flex-row items-center gap-2 text-sm text-slate-700 dark:text-slate-200"
      >
        <input
          v-model="useVoice"
          type="checkbox"
          class="h-4 w-4 accent-blue-600"
        />
        Use voice call instead of SMS
      </label>
      <p v-if="error" :class="errorBoxClass">{{ error }}</p>
      <ModalActions>
        <button type="button" :class="btnSecondary" @click="step = 1">
          Back
        </button>
        <button type="submit" :class="btnPrimary" :disabled="busy">
          {{ busy ? "Requesting…" : "Request code" }}
        </button>
      </ModalActions>
    </form>

    <form v-else class="flex flex-col gap-4" @submit.prevent="verify">
      <p :class="noteClass">
        Step 3 of 3 — enter the verification code received for
        <strong>{{ number }}</strong>.
      </p>
      <label :class="labelClass">
        Verification code
        <input
          v-model="code"
          placeholder="123-456"
          autocomplete="one-time-code"
          :class="inputClass"
        />
      </label>
      <label :class="labelClass">
        Registration PIN (optional)
        <input
          v-model="pin"
          type="password"
          autocomplete="off"
          :class="inputClass"
        />
      </label>
      <p v-if="error" :class="errorBoxClass">{{ error }}</p>
      <ModalActions>
        <button type="button" :class="btnSecondary" @click="step = 2">
          Back
        </button>
        <button type="submit" :class="btnPrimary" :disabled="busy">
          {{ busy ? "Verifying…" : "Verify" }}
        </button>
      </ModalActions>
    </form>
  </BaseModal>
</template>
