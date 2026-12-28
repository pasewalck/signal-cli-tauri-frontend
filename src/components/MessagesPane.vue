<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import AppIcon from "./AppIcon.vue";
import MessageAttachments from "./MessageAttachments.vue";
import { composerTextareaClass } from "../lib/ui";
import type { SignalConfig } from "../lib/store";
import type { Chat, Message, Profile } from "../lib/types";
import {
  chatAvatar,
  chatDisplayName,
  disappearingTimeLabel,
  disappearingTimeShortLabel,
  formatTime,
  initials,
  messageDeliveryClass,
  messageDeliveryLabel,
  profileAvatar,
  profileDisplayName,
} from "../lib/utils";

const props = defineProps<{
  chat: Chat | null;
  messages: Message[];
  profiles: Record<string, Profile>;
  sending: boolean;
  hasOlder: boolean;
  loadingOlder: boolean;
  config: SignalConfig | null;
  apiOnline: boolean;
}>();

const text = defineModel<string>({ required: true });

const emit = defineEmits<{
  send: [];
  loadOlder: [];
  openSettings: [];
}>();

const scroller = ref<HTMLElement | null>(null);
const removedFromGroup = computed(
  () => props.chat?.chatType === "group" && props.chat.removedFromGroup,
);

function senderName(message: Message): string {
  if (!message.sender) return "Unknown";
  return profileDisplayName(
    props.profiles,
    message.accountId,
    message.sender,
  );
}

function isSameSenderAsPrevious(index: number): boolean {
  if (index === 0) return false;
  const current = props.messages[index];
  const previous = props.messages[index - 1];
  return (
    Boolean(current) &&
    Boolean(previous) &&
    previous.messageType !== "system" &&
    current.messageType !== "system" &&
    current.direction === previous.direction &&
    current.sender === previous.sender
  );
}

function isLastFromSender(index: number): boolean {
  const message = props.messages[index];
  if (!message || message.direction !== "incoming") return false;
  const next = props.messages[index + 1];
  if (!next || next.messageType === "system") return true;
  return next.direction !== "incoming" || next.sender !== message.sender;
}

function messageAvatar(message: Message): string | null {
  if (!message.sender) return null;
  return profileAvatar(props.profiles, message.accountId, message.sender);
}

function shouldShowSenderName(index: number): boolean {
  const message = props.messages[index];
  if (
    !message ||
    props.chat?.chatType !== "group" ||
    message.direction !== "incoming"
  ) {
    return false;
  }
  return !isSameSenderAsPrevious(index);
}

let lastChatId: number | null = null;
let lastFirstId: number | null = null;
let lastLength = 0;
let pendingPrepend = false;
let preHeight = 0;
let preTop = 0;

async function scrollToBottom(): Promise<void> {
  await nextTick();
  if (scroller.value) {
    scroller.value.scrollTop = scroller.value.scrollHeight;
  }
}

function handleScroll(): void {
  const el = scroller.value;
  if (!el || !props.hasOlder || props.loadingOlder || pendingPrepend) return;
  if (el.scrollTop <= 80) {
    pendingPrepend = true;
    preHeight = el.scrollHeight;
    preTop = el.scrollTop;
    emit("loadOlder");
  }
}

watch(
  () =>
    [
      props.chat?.id ?? null,
      props.messages.length,
      props.messages[0]?.id ?? null,
    ] as const,
  async ([chatId, length, firstId]) => {
    const chatChanged = chatId !== lastChatId;
    const firstChanged = firstId !== lastFirstId;
    const grew = length > lastLength;
    lastChatId = chatId;
    lastFirstId = firstId;
    lastLength = length;

    if (chatChanged) {
      pendingPrepend = false;
      await scrollToBottom();
      return;
    }
    if (grew && firstChanged && pendingPrepend) {
      await nextTick();
      if (scroller.value) {
        scroller.value.scrollTop =
          preTop + (scroller.value.scrollHeight - preHeight);
      }
      pendingPrepend = false;
      return;
    }
    if (grew) {
      await scrollToBottom();
    }
  },
  { immediate: true },
);

watch(
  () => props.loadingOlder,
  (loading) => {
    if (!loading && pendingPrepend) pendingPrepend = false;
  },
);

function submitMessage(): void {
  if (
    !props.apiOnline ||
    props.sending ||
    !text.value.trim() ||
    removedFromGroup.value
  ) {
    return;
  }
  emit("send");
}
</script>

<template>
  <main class="flex min-h-0 flex-col overflow-hidden bg-white dark:bg-slate-900">
    <template v-if="chat">
      <div class="flex items-center gap-3 bg-white px-4 py-3 dark:bg-slate-900">
        <img
          v-if="chatAvatar(chat, profiles)"
          :src="chatAvatar(chat, profiles) ?? ''"
          alt=""
          class="h-10 w-10 shrink-0 rounded-full object-cover"
        />
        <div
          v-else
          class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-200 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        >
          {{ initials(chatDisplayName(chat, profiles)) }}
        </div>
        <div class="min-w-0">
          <h2 class="truncate text-base font-semibold">
            {{ chatDisplayName(chat, profiles) }}
          </h2>
          <p class="truncate text-xs text-slate-500 dark:text-slate-400">
            {{ chat.identifier }}
          </p>
        </div>
        <div class="ml-auto flex shrink-0 items-center gap-2">
          <span
            v-if="removedFromGroup"
            class="text-[11px] font-semibold text-red-600 dark:text-red-400"
          >
            Removed from group
          </span>
          <span
            v-if="chat.chatType === 'group'"
            class="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400"
            :title="`${chat.members.length} members`"
          >
            <AppIcon name="users" class="h-3.5 w-3.5" />
            {{ chat.members.length }}
          </span>
          <span
            class="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400"
            :title="disappearingTimeLabel(chat.expirationTime)"
          >
            <AppIcon name="clock" class="h-3.5 w-3.5" />
            {{ disappearingTimeShortLabel(chat.expirationTime) }}
          </span>
          <button
            type="button"
            class="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded border border-slate-300 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            title="Chat settings"
            aria-label="Chat settings"
            @click="emit('openSettings')"
          >
            <AppIcon name="menu-vertical" class="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        ref="scroller"
        class="flex min-h-0 flex-1 flex-col overflow-y-auto p-4"
        @scroll="handleScroll"
      >
        <p
          v-if="loadingOlder"
          class="py-2 text-center text-[11px] text-slate-500 dark:text-slate-400"
        >
          Loading older messages…
        </p>
        <p
          v-if="messages.length === 0"
          class="m-auto p-8 text-center text-sm text-slate-500"
        >
          No messages yet
        </p>
        <template
          v-for="(message, index) in messages"
          :key="message.id"
        >
          <div
            v-if="message.messageType === 'system'"
            class="my-1 flex justify-center"
          >
            <span
              class="whitespace-pre-line rounded-full bg-slate-100 px-3 py-1 text-center text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400"
            >
              {{ message.body }}
            </span>
          </div>
          <div
            v-else
            class="flex items-end gap-2"
            :class="[
              message.direction === 'outgoing' ? 'justify-end' : 'justify-start',
              index === 0
                ? ''
                : isSameSenderAsPrevious(index)
                  ? 'mt-0.5'
                  : 'mt-2',
            ]"
          >
          <template
            v-if="message.direction === 'incoming' && chat.chatType === 'group'"
          >
            <template v-if="isLastFromSender(index)">
              <img
                v-if="messageAvatar(message)"
                :src="messageAvatar(message) ?? ''"
                alt=""
                class="h-8 w-8 shrink-0 rounded-full object-cover"
              />
              <span
                v-else
                class="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                {{ initials(senderName(message)) }}
              </span>
            </template>
            <span v-else class="h-8 w-8 shrink-0"></span>
          </template>
          <div
            class="flex max-w-[70%] flex-col gap-1"
            :class="
              message.direction === 'outgoing' ? 'items-end' : 'items-start'
            "
          >
            <div
              class="flex max-w-full flex-col gap-1 rounded-lg px-3 py-2 text-sm"
              :class="
                message.direction === 'outgoing'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
              "
            >
              <span
                v-if="shouldShowSenderName(index)"
                class="text-[10px] font-semibold text-slate-500 dark:text-slate-400"
              >
                {{ senderName(message) }}
              </span>
              <p
                v-if="message.messageType === 'deleted'"
                class="italic"
                :class="
                  message.direction === 'outgoing'
                    ? 'text-blue-100'
                    : 'text-slate-500 dark:text-slate-400'
                "
              >
                This message was deleted
              </p>
              <p
                v-else-if="message.body"
                class="whitespace-pre-wrap break-words leading-relaxed"
              >
                {{ message.body }}
              </p>
              <span
                v-else
                :class="
                  message.direction === 'outgoing'
                    ? 'italic text-blue-100'
                    : 'italic text-slate-500 dark:text-slate-400'
                "
              >
                {{
                  message.messageType === "reaction" ? "Reaction" : "(no text)"
                }}
              </span>
              <MessageAttachments
                v-if="message.attachmentsJson"
                :config="config"
                :attachments-json="message.attachmentsJson"
                :outgoing="message.direction === 'outgoing'"
              />
              <div
                v-if="message.reactions.length > 0"
                class="flex flex-wrap gap-1"
              >
                <span
                  v-for="(reaction, index) in message.reactions"
                  :key="`${reaction.sender}-${index}`"
                  class="px-1.5 py-0.5 text-xs leading-none"
                  :class="
                    message.direction === 'outgoing'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                  "
                  :title="reaction.sender"
                >
                  {{ reaction.emoji }}
                </span>
              </div>
              <time
                class="self-end text-[10px]"
                :class="
                  message.direction === 'outgoing'
                    ? 'text-blue-100'
                    : 'text-slate-500 dark:text-slate-400'
                "
              >
                {{ formatTime(message.signalTimestamp) }}
                <span
                  v-if="messageDeliveryLabel(message)"
                  :class="messageDeliveryClass(message)"
                >
                  {{ messageDeliveryLabel(message) }}
                </span>
              </time>
            </div>
          </div>
          </div>
        </template>
      </div>

      <form
        class="flex items-end gap-2.5 bg-white px-4 py-3 dark:bg-slate-900"
        @submit.prevent="submitMessage"
      >
        <textarea
          v-model="text"
          rows="1"
          :placeholder="
            removedFromGroup
              ? 'You were removed from this group'
              : 'Write a message…'
          "
          :class="composerTextareaClass"
          :disabled="removedFromGroup"
          @keydown.enter.exact.prevent="submitMessage"
        ></textarea>
        <button
          type="submit"
          class="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full bg-blue-600 text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
          :class="sending ? 'animate-pulse' : ''"
          :disabled="!apiOnline || sending || !text.trim() || removedFromGroup"
          :title="
            !apiOnline ? 'Signal API is offline' : sending ? 'Sending…' : 'Send'
          "
          aria-label="Send message"
        >
          <AppIcon name="send" class="h-4 w-4" />
        </button>
      </form>
    </template>
    <p v-else class="m-auto p-8 text-center text-sm text-slate-500">
      Select a chat to view messages
    </p>
  </main>
</template>
