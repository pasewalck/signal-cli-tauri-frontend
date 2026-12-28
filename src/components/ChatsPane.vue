<script setup lang="ts">
import { ref, watch } from "vue";
import AppIcon from "./AppIcon.vue";
import { getLatestMessages } from "../lib/db";
import type { Chat, Message, Profile } from "../lib/types";
import {
  chatAvatar,
  chatDisplayName,
  formatTime,
  initials,
  profileDisplayName,
} from "../lib/utils";

const props = defineProps<{
  chats: Chat[];
  selectedChatId: number | null;
  profiles: Record<string, Profile>;
  hasMore: boolean;
  loadingMore: boolean;
}>();

const emit = defineEmits<{
  select: [chatId: number];
  loadMore: [];
}>();

const search = defineModel<string>("search", { default: "" });
const latestMessages = ref<Record<number, Message>>({});
const scroller = ref<HTMLElement | null>(null);
let previewRequest = 0;

function handleScroll(): void {
  const el = scroller.value;
  if (!el || !props.hasMore || props.loadingMore) return;
  if (el.scrollHeight - el.scrollTop - el.clientHeight <= 80) {
    emit("loadMore");
  }
}

watch(
  () =>
    props.chats
      .map(
        (chat) =>
          `${chat.id}:${chat.lastMessageAt ?? 0}:${chat.updatedAt ?? 0}`,
      )
      .join("|"),
  async () => {
    const request = ++previewRequest;
    const ids = props.chats.map((chat) => chat.id);
    if (ids.length === 0) {
      latestMessages.value = {};
      return;
    }
    try {
      const latest = await getLatestMessages(ids);
      if (request === previewRequest) {
        latestMessages.value = latest;
      }
    } catch (e) {
      console.error("Could not load latest messages", e);
    }
  },
  { immediate: true }
);

function chatPreview(chat: Chat): string {
  const latest = latestMessages.value[chat.id];
  if (!latest) return "No messages yet";
  const sender =
    latest.direction === "outgoing"
      ? "You"
      : (() => {
          if (!latest.sender) return "";
          return profileDisplayName(
            props.profiles,
            latest.accountId,
            latest.sender,
          );
        })();
  if (latest.messageType === "system") {
    return latest.body?.trim() || "Chat updated";
  }
  const body =
    latest.messageType === "deleted"
      ? "This message was deleted"
      : latest.body?.trim() || "(no text)";
  return sender ? `${sender}: ${body}` : body;
}
</script>

<template>
  <section
    class="flex min-h-0 flex-col overflow-hidden border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
  >
    <div
      class="px-3.5 pb-2 pt-3 text-[11px] font-bold text-slate-500 dark:text-slate-400"
    >
      Chats
    </div>

    <div class="relative px-2 pb-2">
      <AppIcon
        name="search"
        class="pointer-events-none absolute left-4 top-4 h-4 w-4 -translate-y-1/2 text-slate-400"
      />
      <input
        v-model="search"
        type="search"
        placeholder="Search chats"
        class="w-full rounded bg-slate-100 py-2 pl-8 pr-2.5 text-xs text-slate-900 outline-none placeholder:text-slate-400 dark:bg-slate-800/70 dark:text-slate-100"
      />
    </div>

    <div
      ref="scroller"
      class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2"
      @scroll="handleScroll"
    >
      <p
        v-if="chats.length === 0"
        class="p-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400"
      >
        {{
          search.trim()
            ? "No chats match your search."
            : "No chats yet. Select an account or wait for messages."
        }}
      </p>
      <button
        v-for="chat in chats"
        :key="chat.id"
        class="flex w-full items-center gap-2.5 rounded px-3 py-2.5 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800/70"
        :class="
          chat.id === selectedChatId ? 'bg-slate-100 dark:bg-slate-800/70' : ''
        "
        @click="emit('select', chat.id)"
      >
        <img
          v-if="chatAvatar(chat, profiles)"
          :src="chatAvatar(chat, profiles) ?? ''"
          alt=""
          class="h-8 w-8 shrink-0 rounded-full object-cover"
        />
        <span
          v-else
          class="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-200 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        >
          {{ initials(chatDisplayName(chat, props.profiles)) }}
        </span>
        <span class="flex min-w-0 flex-1 flex-col">
          <strong class="truncate text-sm font-medium">{{
            chatDisplayName(chat, profiles)
          }}</strong>
          <small
            class="truncate text-[11px] text-slate-500 dark:text-slate-400"
          >
            {{ chatPreview(chat) }}
          </small>
        </span>
        <span class="flex shrink-0 flex-col items-end gap-1 self-start">
          <time
            v-if="chat.lastMessageAt"
            class="whitespace-nowrap text-[10px] text-slate-500 dark:text-slate-400"
          >
            {{ formatTime(chat.lastMessageAt) }}
          </time>
          <span
            v-if="chat.unreadCount > 0"
            class="min-w-5 rounded-full bg-blue-600 px-1.5 text-center text-[10px] font-bold leading-5 text-white"
          >
            {{ chat.unreadCount }}
          </span>
        </span>
      </button>
      <p
        v-if="loadingMore"
        class="py-2 text-center text-[11px] text-slate-500 dark:text-slate-400"
      >
        Loading more chats…
      </p>
    </div>
  </section>
</template>
