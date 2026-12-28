<script setup lang="ts">
import type { ListenerStatus } from "../lib/types";
import { statusDotClass } from "../lib/utils";

defineProps<{
  status: ListenerStatus["status"];
  title?: string;
  compact?: boolean;
}>();
</script>

<template>
  <span
    class="absolute h-2 w-2 rounded-full"
    :class="[
      statusDotClass(status),
      compact ? '-bottom-0.5 -right-0.5' : 'bottom-1.5 right-1.5',
    ]"
    :title="title"
  ></span>
</template>
