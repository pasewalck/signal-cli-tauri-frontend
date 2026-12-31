<script setup lang="ts">
import { onUnmounted, ref } from "vue";
import { useModalForm } from "../composables/useModalForm";
import { addAccount } from "../lib/db";
import { SignalApiClient, signalAccountIdentifier } from "../lib/signalApi";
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
import { errorMessage } from "../lib/utils";

const props = defineProps<{ config: SignalConfig | null }>();

const emit = defineEmits<{
  linked: [account: Account];
}>();

const deviceName = ref("signal-cli-hub");
const qrUrl = ref<string | null>(null);
const waiting = ref(false);
const status = ref<string | null>(null);

const { busy, error, run } = useModalForm({});

let pollTimer: number | undefined;
let baseline = new Set<string>();
let checkInFlight = false;

function clearTimer(): void {
  if (pollTimer !== undefined) {
    window.clearInterval(pollTimer);
    pollTimer = undefined;
  }
}

function clearQr(): void {
  if (qrUrl.value) {
    URL.revokeObjectURL(qrUrl.value);
    qrUrl.value = null;
  }
}

function stop(): void {
  clearTimer();
  clearQr();
  waiting.value = false;
}

onUnmounted(stop);

async function start(): Promise<void> {
  if (busy.value) return;
  status.value = null;
  if (!deviceName.value.trim()) {
    error.value = "Device name is required.";
    return;
  }
  await run(async () => {
    const config = requireSignalConfig(props.config);
    stop();
    const client = new SignalApiClient(config);
    const accounts = await client.listAccounts();
    baseline = new Set(accounts.map(signalAccountIdentifier).filter(Boolean));
    const blob = await client.fetchQrCodeLink(deviceName.value.trim());
    qrUrl.value = URL.createObjectURL(blob);
    waiting.value = true;
    status.value = "Waiting for the new device to be linked…";
    pollTimer = window.setInterval(() => {
      void checkLinked();
    }, 2000);
  });
}

async function checkLinked(): Promise<void> {
  const config = props.config;
  if (!config || !waiting.value || checkInFlight) return;
  checkInFlight = true;
  try {
    const client = new SignalApiClient(config);
    const accounts = await client.listAccounts();
    if (!waiting.value) return;
    const fresh = accounts.find((account) => {
      const identifier = signalAccountIdentifier(account);
      return Boolean(identifier) && !baseline.has(identifier);
    });
    if (!fresh) return;

    clearTimer();
    waiting.value = false;
    clearQr();
    const identifier = signalAccountIdentifier(fresh);
    const account = await addAccount(
      identifier,
      undefined,
      fresh.aci ?? undefined,
      "linked",
    );
    status.value = `Linked ${identifier}.`;
    emit("linked", account);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    checkInFlight = false;
  }
}
</script>

<template>
  <form class="flex flex-col gap-4" @submit.prevent="start">
    <p :class="noteClass">
      Link this Signal CLI instance as a secondary device. In Signal on your
      phone open
      <strong>Settings → Linked devices → Link a new device</strong>, then scan
      the QR code.
    </p>

    <label :class="labelClass">
      Device name
      <input
        v-model="deviceName"
        placeholder="signal-cli-hub"
        :class="inputClass"
      />
    </label>

    <button type="submit" :class="btnPrimary" :disabled="busy">
      {{
        busy ? "Generating…" : qrUrl ? "Refresh QR code" : "Generate QR code"
      }}
    </button>

    <div v-if="qrUrl" class="flex flex-col items-center gap-2">
      <img
        :src="qrUrl"
        alt="Signal device link QR code"
        class="h-56 w-56 border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
      />
      <p
        v-if="status"
        class="text-center text-xs text-slate-500 dark:text-slate-400"
      >
        {{ status }}
      </p>
      <button
        v-if="waiting"
        type="button"
        :class="btnSecondary"
        @click="checkLinked"
      >
        Check now
      </button>
    </div>

    <p
      v-if="status && !qrUrl"
      class="text-center text-xs text-slate-500 dark:text-slate-400"
    >
      {{ status }}
    </p>
    <p v-if="error" :class="errorBoxClass">{{ error }}</p>
  </form>
</template>
