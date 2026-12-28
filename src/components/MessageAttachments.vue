<script setup lang="ts">
import { computed, ref } from "vue";
import { parseAttachments, downloadAttachment } from "../lib/attachments";
import type { SignalConfig } from "../lib/store";
import { errorMessage } from "../lib/utils";

const props = defineProps<{
  config: SignalConfig | null;
  attachmentsJson: string;
  outgoing: boolean;
}>();

const attachments = computed(() => parseAttachments(props.attachmentsJson));
const loadingIds = ref<Record<string, boolean>>({});
const errors = ref<Record<string, string | null>>({});

async function download(id: string): Promise<void> {
  if (!props.config || loadingIds.value[id]) return;
  const attachment = attachments.value.find((item) => item.id === id);
  if (!attachment) return;
  loadingIds.value = { ...loadingIds.value, [id]: true };
  errors.value = { ...errors.value, [id]: null };
  try {
    await downloadAttachment(props.config, attachment);
  } catch (e) {
    errors.value = { ...errors.value, [id]: errorMessage(e) };
  } finally {
    loadingIds.value = { ...loadingIds.value, [id]: false };
  }
}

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
    <div
      v-for="attachment in attachments"
      :key="attachment.id"
      class="flex items-center gap-2 text-[10px]"
    >
      <span
        class="max-w-[180px] truncate"
        :class="
          outgoing
            ? 'text-blue-100'
            : 'text-slate-600 dark:text-slate-300'
        "
      >
        {{ label(attachment.contentType, attachment.filename, attachment.isVoiceNote) }}
      </span>
      <span
        v-if="errors[attachment.id]"
        :class="outgoing ? 'text-red-200' : 'text-red-600 dark:text-red-400'"
        :title="errors[attachment.id] ?? undefined"
      >
        Failed
      </span>
      <button
        type="button"
        class="cursor-pointer px-1.5 py-0.5 text-[10px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
        :class="
          outgoing
            ? 'bg-white/20 text-white hover:bg-white/30'
            : 'bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600'
        "
        :disabled="!config || loadingIds[attachment.id]"
        @click="download(attachment.id)"
      >
        {{ loadingIds[attachment.id] ? "Saving…" : "Download" }}
      </button>
    </div>
  </div>
</template>
