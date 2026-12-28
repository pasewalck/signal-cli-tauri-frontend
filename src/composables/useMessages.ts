import { ref, type Ref } from "vue";
import { listMessages } from "../lib/db";
import type { Message } from "../lib/types";

const MESSAGE_PAGE_SIZE = 50;

function sortMessages(a: Message, b: Message): number {
  return a.signalTimestamp - b.signalTimestamp || a.id - b.id;
}

export function useMessages(
  selectedChatId: Ref<number | null>,
  onError: (error: unknown) => void,
) {
  const messages = ref<Message[]>([]);
  const hasOlderMessages = ref(false);
  const loadingOlderMessages = ref(false);

  function mergeMessages(chatId: number, snapshot: Message[]): void {
    const merged = new Map<number, Message>();
    for (const message of snapshot) merged.set(message.id, message);
    for (const message of messages.value) {
      if (message.chatId === chatId) merged.set(message.id, message);
    }
    messages.value = [...merged.values()].sort(sortMessages);
  }

  function upsertMessage(message: Message): void {
    if (message.chatId !== selectedChatId.value) return;
    const index = messages.value.findIndex((item) => item.id === message.id);
    if (index >= 0) {
      const next = [...messages.value];
      next[index] = message;
      messages.value = next;
      return;
    }
    messages.value = [...messages.value, message].sort(sortMessages);
  }

  function clearMessages(): void {
    messages.value = [];
    hasOlderMessages.value = false;
    loadingOlderMessages.value = false;
  }

  async function loadChat(chatId: number): Promise<void> {
    clearMessages();
    const list = await listMessages(chatId, MESSAGE_PAGE_SIZE);
    if (selectedChatId.value !== chatId) return;
    hasOlderMessages.value = list.length >= MESSAGE_PAGE_SIZE;
    mergeMessages(chatId, list);
  }

  async function refreshLatest(chatId: number): Promise<void> {
    if (selectedChatId.value !== chatId) return;
    const latest = await listMessages(chatId, MESSAGE_PAGE_SIZE);
    if (selectedChatId.value !== chatId) return;
    mergeMessages(chatId, latest);
  }

  async function loadOlderMessages(): Promise<void> {
    const chatId = selectedChatId.value;
    if (
      chatId === null ||
      loadingOlderMessages.value ||
      !hasOlderMessages.value
    ) {
      return;
    }
    const oldestTimestamp = messages.value[0]?.signalTimestamp;
    if (oldestTimestamp === undefined) {
      hasOlderMessages.value = false;
      return;
    }

    loadingOlderMessages.value = true;
    try {
      const older = await listMessages(
        chatId,
        MESSAGE_PAGE_SIZE,
        oldestTimestamp,
      );
      if (selectedChatId.value !== chatId) return;
      if (older.length === 0) {
        hasOlderMessages.value = false;
        return;
      }
      mergeMessages(chatId, older);
      hasOlderMessages.value = older.length >= MESSAGE_PAGE_SIZE;
    } catch (e) {
      onError(e);
    } finally {
      loadingOlderMessages.value = false;
    }
  }

  return {
    messages,
    hasOlderMessages,
    loadingOlderMessages,
    upsertMessage,
    clearMessages,
    loadChat,
    refreshLatest,
    loadOlderMessages,
  };
}
