<script setup lang="ts">
import { computed, ref, watch } from "vue";
import BaseModal from "./BaseModal.vue";
import ModalActions from "./ModalActions.vue";
import { useModalForm } from "../composables/useModalForm";
import {
  normalizeApiUrl,
  saveSignalConfig,
  type SignalConfig,
} from "../lib/store";
import { SignalApiClient, type ApiStatus } from "../lib/signalApi";
import { errorMessage } from "../lib/utils";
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
  canClose: boolean;
}>();

const emit = defineEmits<{
  close: [];
  saved: [config: SignalConfig];
}>();

const apiUrl = ref("");
const token = ref("");
const testing = ref(false);
const testStatus = ref<ApiStatus | null>(null);

const hasToken = computed(() => Boolean(props.config?.token));

function tokenForEndpoint(normalizedUrl: string): string {
  const entered = token.value.trim();
  if (entered) return entered;
  if (props.config?.apiUrl === normalizedUrl) return props.config.token;
  return "";
}

const { busy, error, run } = useModalForm({
  open: () => props.open,
  reset: () => {
    token.value = "";
    apiUrl.value = props.config?.apiUrl ?? "";
    testing.value = false;
    testStatus.value = null;
  },
});

watch([apiUrl, token], () => {
  testStatus.value = null;
});

async function testConnection(): Promise<void> {
  if (testing.value || busy.value) return;
  error.value = null;
  testStatus.value = null;

  let normalizedUrl: string;
  try {
    normalizedUrl = normalizeApiUrl(apiUrl.value);
  } catch (e) {
    error.value = errorMessage(e);
    return;
  }
  const finalToken = tokenForEndpoint(normalizedUrl);
  if (!finalToken) {
    error.value =
      "Signal API token is required when changing the API URL.";
    return;
  }

  testing.value = true;
  try {
    testStatus.value = await new SignalApiClient({
      apiUrl: normalizedUrl,
      token: finalToken,
    }).checkStatus();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    testing.value = false;
  }
}

async function save() {
  await run(async () => {
    const url = apiUrl.value.trim();
    if (!url) throw new Error("Signal API URL is required.");
    const normalizedUrl = normalizeApiUrl(url);
    if (!tokenForEndpoint(normalizedUrl)) {
      throw new Error(
        "Signal API token is required when changing the API URL.",
      );
    }
    const saved = await saveSignalConfig(url, token.value.trim() || undefined);
    emit("saved", saved);
  });
}
</script>

<template>
  <BaseModal :open="open" :can-close="canClose" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="save">
      <h2 class="text-base font-semibold">
        {{ hasToken ? "Signal API settings" : "Connect to Signal API" }}
      </h2>
      <p :class="noteClass">
        Connection details are saved using the Tauri store plugin.
      </p>

      <label :class="labelClass">
        API URL
        <input
          v-model="apiUrl"
          type="url"
          placeholder="http://localhost:8880"
          autocomplete="off"
          :class="inputClass"
        />
      </label>

      <label :class="labelClass">
        API token
        <input
          v-model="token"
          type="password"
          :placeholder="
            hasToken
              ? 'Saved — leave blank only if the API URL is unchanged'
              : 'Bearer token'
          "
          autocomplete="off"
          :class="inputClass"
        />
      </label>

      <p
        v-if="testStatus"
        class="text-xs font-medium"
        :class="
          testStatus === 'online'
            ? 'text-green-600 dark:text-green-400'
            : testStatus === 'invalid' || testStatus === 'unauthorized'
              ? 'text-red-600 dark:text-red-400'
              : 'text-amber-600 dark:text-amber-400'
        "
      >
        API health: {{ testStatus }}
      </p>
      <p v-if="error" :class="errorBoxClass">{{ error }}</p>

      <ModalActions>
        <button
          v-if="canClose"
          type="button"
          :class="btnSecondary"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="button"
          :class="btnSecondary"
          :disabled="busy || testing"
          @click="testConnection"
        >
          {{ testing ? "Testing…" : "Test connection" }}
        </button>
        <button type="submit" :class="btnPrimary" :disabled="busy || testing">
          {{ busy ? "Saving…" : "Save" }}
        </button>
      </ModalActions>
    </form>
  </BaseModal>
</template>
