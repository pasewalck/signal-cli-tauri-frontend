<script setup lang="ts">
import { nextTick, ref, watch } from "vue";

const props = withDefaults(
  defineProps<{
    open: boolean;
    canClose?: boolean;
  }>(),
  { canClose: true },
);

const emit = defineEmits<{
  close: [];
}>();

const dialog = ref<HTMLElement | null>(null);
let previouslyFocused: HTMLElement | null = null;

function close() {
  if (props.canClose) emit("close");
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      previouslyFocused =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      await nextTick();
      dialog.value?.focus();
    } else {
      previouslyFocused?.focus();
      previouslyFocused = null;
    }
  },
);
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-10 grid place-items-center bg-black/45 p-4"
    @click.self="close"
    @keydown.escape.stop="close"
  >
    <div
      ref="dialog"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      class="flex max-h-[85vh] w-full max-w-md flex-col gap-4 overflow-y-auto border border-slate-200 bg-white p-5 shadow-2xl outline-none dark:border-slate-700 dark:bg-slate-900"
    >
      <slot />
    </div>
  </div>
</template>
