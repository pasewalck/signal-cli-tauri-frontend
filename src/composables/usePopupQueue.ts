import { computed, shallowRef } from "vue";

export type PopupName =
  | "warning"
  | "settings"
  | "register"
  | "account-settings"
  | "delete-history"
  | "add-device"
  | "update-profile"
  | "username"
  | "account-type"
  | "chat-settings";

const queue = shallowRef<PopupName[]>([]);
const active = computed<PopupName | null>(() => queue.value[0] ?? null);

function open(name: PopupName, options: { queue?: boolean } = {}): void {
  const remaining = queue.value.filter((item) => item !== name);
  queue.value = options.queue
    ? [...remaining, name]
    : [name, ...remaining];
}

function close(name: PopupName): void {
  queue.value = queue.value.filter((item) => item !== name);
}

function reset(names: PopupName[] = []): void {
  queue.value = [...names];
}

export function usePopupQueue() {
  return { active, open, close, reset };
}
