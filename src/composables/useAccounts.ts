import { ref } from "vue";
import { listAccounts } from "../lib/db";
import type { Account } from "../lib/types";
import { accountDisplayName } from "../lib/utils";

export function useAccounts() {
  const accounts = ref<Account[]>([]);
  const loading = ref(true);

  function upsertAccount(account: Account): void {
    const exists = accounts.value.some((item) => item.id === account.id);
    accounts.value = exists
      ? accounts.value.map((item) => (item.id === account.id ? account : item))
      : [...accounts.value, account].sort((a, b) =>
          accountDisplayName(a).localeCompare(accountDisplayName(b)),
        );
  }

  function dropAccount(accountId: number): void {
    accounts.value = accounts.value.filter((item) => item.id !== accountId);
  }

  async function refreshAccounts(): Promise<void> {
    try {
      accounts.value = await listAccounts();
    } catch (e) {
      console.error("Could not refresh accounts", e);
    }
  }

  return { accounts, loading, upsertAccount, dropAccount, refreshAccounts };
}
