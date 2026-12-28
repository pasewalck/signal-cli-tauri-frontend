import { ref, watch } from "vue";
import { errorMessage } from "../lib/utils";

export function useModalForm(options: {
  open?: () => boolean;
  reset?: () => void;
}) {
  const busy = ref(false);
  const error = ref<string | null>(null);

  if (options.open) {
    watch(options.open, (open) => {
      if (!open) return;
      options.reset?.();
      busy.value = false;
      error.value = null;
    });
  }

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy.value) return;
    error.value = null;
    busy.value = true;
    try {
      await action();
    } catch (e) {
      error.value = errorMessage(e);
    } finally {
      busy.value = false;
    }
  }

  return { busy, error, run };
}
