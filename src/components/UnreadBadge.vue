<script setup lang="ts">
defineProps<{
  count: number;
  compact?: boolean;
}>();
</script>

<template>
  <span
    v-if="count > 0"
    class="rounded-full bg-blue-600 text-center font-bold text-white"
    :class="
      compact
        ? 'absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center px-0.5 text-[9px] leading-none'
        : 'mr-4 min-w-5 shrink-0 px-1.5 text-[10px] leading-5'
    "
  >
    {{ count }}
  </span>
</template>
