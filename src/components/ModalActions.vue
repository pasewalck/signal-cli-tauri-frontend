<script setup lang="ts">
import { modalActionsClass } from "../lib/ui";
</script>

<template>
  <div :class="modalActionsClass">
    <slot />
  </div>
</template>
