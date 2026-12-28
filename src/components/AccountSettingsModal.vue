<script setup lang="ts">
import { ref, watch } from "vue";
import AccountBaseModal from "./AccountBaseModal.vue";
import AccountTypeModal from "./AccountTypeModal.vue";
import AddDeviceModal from "./AddDeviceModal.vue";
import UpdateProfileModal from "./UpdateProfileModal.vue";
import UsernameModal from "./UsernameModal.vue";
import { updateAccountUsername } from "../lib/db";
import { usePopupQueue } from "../composables/usePopupQueue";
import { SignalApiClient, type SignalDevice } from "../lib/signalApi";
import type { SignalConfig } from "../lib/store";
import type { Account } from "../lib/types";
import { errorMessage } from "../lib/utils";

const props = defineProps<{
  open: boolean;
  account: Account | null;
  config: SignalConfig | null;
}>();

const emit = defineEmits<{
  close: [];
  accountUpdated: [account: Account];
  remove: [accountId: number];
}>();

const { active: activePopup, open: openPopup, close: closePopup } =
  usePopupQueue();

const devices = ref<SignalDevice[]>([]);
const devicesLoading = ref(false);
const devicesError = ref<string | null>(null);
const addDeviceSuccess = ref<string | null>(null);
const usernameError = ref<string | null>(null);
const removingUsername = ref(false);

async function loadDevices(): Promise<void> {
  const account = props.account;
  const config = props.config;
  devicesError.value = null;
  if (!account || !config) {
    devices.value = [];
    return;
  }
  devicesLoading.value = true;
  try {
    devices.value = await new SignalApiClient(config).listDevices(
      account.number,
    );
  } catch (e) {
    devices.value = [];
    devicesError.value = errorMessage(e);
  } finally {
    devicesLoading.value = false;
  }
}

function handleDeviceAdded(account: Account): void {
  closePopup("add-device");
  addDeviceSuccess.value = "Device linked.";
  emit("accountUpdated", account);
}

function handleProfileUpdated(account: Account): void {
  closePopup("update-profile");
  emit("accountUpdated", account);
}

function handleUsernameUpdated(account: Account): void {
  closePopup("username");
  emit("accountUpdated", account);
}

async function removeUsername(): Promise<void> {
  const account = props.account;
  const config = props.config;
  if (!account || !config || !account.username) return;
  if (!window.confirm(`Remove username ${account.username}?`)) return;
  usernameError.value = null;
  removingUsername.value = true;
  try {
    await new SignalApiClient(config).deleteUsername(account.number);
    const updated = await updateAccountUsername(account.id, null);
    emit("accountUpdated", updated);
  } catch (e) {
    usernameError.value = errorMessage(e);
  } finally {
    removingUsername.value = false;
  }
}

function handleTypeUpdated(account: Account): void {
  closePopup("account-type");
  emit("accountUpdated", account);
}

function removeAccount(): void {
  if (!props.account) return;
  emit("remove", props.account.id);
  emit("close");
}

watch(
  () =>
    [
      props.account?.id ?? null,
      props.account?.kind ?? null,
      props.config,
      activePopup.value,
    ] as const,
  ([accountId, kind, config, popup], previous) => {
    if (!previous || previous[0] !== accountId) {
      addDeviceSuccess.value = null;
      usernameError.value = null;
    }
    if (popup !== "account-settings") return;
    if (accountId === null || kind !== "primary") {
      devices.value = [];
      devicesError.value = null;
      return;
    }
    const shouldReload =
      !previous ||
      previous[0] !== accountId ||
      previous[1] !== kind ||
      previous[2] !== config ||
      previous[3] !== "account-settings";
    if (shouldReload) void loadDevices();
  },
  { immediate: true },
);
</script>

<template>
  <AccountBaseModal
    :open="open"
    :account="account"
    :devices="devices"
    :devices-loading="devicesLoading"
    :devices-error="devicesError"
    :add-device-success="addDeviceSuccess"
    :username-error="usernameError"
    :removing-username="removingUsername"
    @close="emit('close')"
    @remove="removeAccount"
    @update-profile="openPopup('update-profile')"
    @username="openPopup('username')"
    @remove-username="removeUsername"
    @account-type="openPopup('account-type')"
    @refresh-devices="loadDevices"
    @add-device="openPopup('add-device')"
  />

  <AddDeviceModal
    v-if="account?.kind === 'primary'"
    :open="activePopup === 'add-device'"
    :account="account"
    :config="config"
    @close="closePopup('add-device')"
    @linked="handleDeviceAdded"
  />
  <UpdateProfileModal
    :open="activePopup === 'update-profile'"
    :account="account"
    :config="config"
    @close="closePopup('update-profile')"
    @updated="handleProfileUpdated"
  />
  <UsernameModal
    :open="activePopup === 'username'"
    :account="account"
    :config="config"
    @close="closePopup('username')"
    @updated="handleUsernameUpdated"
  />
  <AccountTypeModal
    :open="activePopup === 'account-type'"
    :account="account"
    @close="closePopup('account-type')"
    @updated="handleTypeUpdated"
  />
</template>
