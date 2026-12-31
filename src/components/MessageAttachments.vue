<script setup lang="ts">
import { computed, ref } from "vue";
import BaseModal from "./BaseModal.vue";
import ModalActions from "./ModalActions.vue";
import { parseAttachments } from "../lib/attachments";
import { btnPrimary } from "../lib/ui";

const props = defineProps<{
  attachmentsJson: string;
  outgoing: boolean;
}>();

const attachments = computed(() => parseAttachments(props.attachmentsJson));
const noticeOpen = ref(false);

function label(contentType: string | null, filename: string | null, isVoiceNote: boolean): string {
  if (filename) return filename;
  if (isVoiceNote) return "Voice message";
  if (contentType) {
    const type = contentType.split("/")[1]?.split(";")[0];
    return type ? `Attachment (${type})` : "Attachment";
  }
  return "Attachment";
}
</script>

<template>
  <div v-if="attachments.length > 0" class="flex flex-col gap-1">
    <button
      v-for="attachment in attachments"
      :key="attachment.id"
      type="button"
      class="flex cursor-pointer items-center gap-2 text-left text-[10px]"
      :class="
        outgoing
          ? 'text-blue-100 hover:text-white'
          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
      "
      @click="noticeOpen = true"
    >
      <span class="max-w-[180px] truncate">
        {{ label(attachment.contentType, attachment.filename, attachment.isVoiceNote) }}
      </span>
    </button>
    <BaseModal :open="noticeOpen" @close="noticeOpen = false">
      <h2 class="text-base font-semibold">Attachments</h2>
      <p class="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
        Attachment download is not available in this app.
      </p>
      <ModalActions>
        <button type="button" :class="btnPrimary" @click="noticeOpen = false">
          Close
        </button>
      </ModalActions>
    </BaseModal>
  </div>
</template>
