import { ref } from "vue";
import type { Chat } from "../lib/types";

function sortChats(a: Chat, b: Chat): number {
  const byTime = (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0);
  if (byTime !== 0) return byTime;
  return (a.name ?? a.identifier).localeCompare(
    b.name ?? b.identifier,
    undefined,
    { sensitivity: "base" },
  );
}

export function useChats() {
  const chats = ref<Chat[]>([]);

  function setChats(list: Chat[]): void {
    chats.value = list;
  }

  function upsertChat(chat: Chat): void {
    const byId = new Map(chats.value.map((item) => [item.id, item]));
    byId.set(chat.id, chat);
    chats.value = [...byId.values()].sort(sortChats);
  }

  function appendChats(list: Chat[]): void {
    const byId = new Map(chats.value.map((item) => [item.id, item]));
    for (const chat of list) {
      if (!byId.has(chat.id)) byId.set(chat.id, chat);
    }
    chats.value = [...byId.values()].sort(sortChats);
  }

  function clearChats(): void {
    chats.value = [];
  }

  return { chats, setChats, upsertChat, appendChats, clearChats };
}
