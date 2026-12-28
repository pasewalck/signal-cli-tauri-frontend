<script setup lang="ts">
import BaseModal from "./BaseModal.vue";
import ModalActions from "./ModalActions.vue";
import { btnPrimary } from "../lib/ui";

defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  close: [];
}>();
</script>

<template>
  <BaseModal :open="open" :can-close="false">
    <h2 class="text-base font-semibold">Info</h2>
    <p class="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
      This software and the bundled software are not designed, authorized,
      supported, affiliated, maintained, or endorsed by Signal. This software is
      not currently actively maintained or updated. Use at your own risk.
    </p>
    <ModalActions>
      <button type="button" :class="btnPrimary" @click="emit('close')">
        I understand
      </button>
    </ModalActions>
  </BaseModal>
</template>
