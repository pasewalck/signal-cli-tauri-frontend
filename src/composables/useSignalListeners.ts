import type { Ref } from "vue";
import { receiveMessages } from "../lib/signalApi";
import type { SignalConfig } from "../lib/store";
import type { Account, ListenerStatus } from "../lib/types";

export function useSignalListeners(options: {
  config: Ref<SignalConfig | null>;
  connectionStatus: Ref<Record<string, ListenerStatus>>;
  onEnvelope: (accountNumber: string, envelope: Record<string, unknown>) => void;
  onError: (message: string) => void;
  isHealthy: () => boolean;
}) {
  const listeners = new Map<string, () => void>();

  function stopListener(accountNumber: string): void {
    const stop = listeners.get(accountNumber);
    if (!stop) return;
    stop();
    listeners.delete(accountNumber);
  }

  function stopAllListeners(): void {
    for (const accountNumber of [...listeners.keys()]) {
      stopListener(accountNumber);
    }
  }

  function startListener(accountNumber: string): void {
    const currentConfig = options.config.value;
    if (!currentConfig) return;
    if (!options.isHealthy()) {
      throw new Error("Signal API is not online; cannot receive messages.");
    }
    if (listeners.has(accountNumber)) return;
    const stop = receiveMessages(currentConfig, accountNumber, {
      onEnvelope: (account, envelope) => options.onEnvelope(account, envelope),
      onStatus: (status) => {
        options.connectionStatus.value = {
          ...options.connectionStatus.value,
          [status.accountNumber]: status,
        };
        if (status.status === "error" && status.error) {
          options.onError(`Listener ${status.accountNumber}: ${status.error}`);
        }
      },
    });
    listeners.set(accountNumber, stop);
  }

  function startAllListeners(accounts: Account[]): void {
    if (!options.config.value) return;
    for (const account of accounts) startListener(account.number);
  }

  return { startListener, stopListener, stopAllListeners, startAllListeners };
}
