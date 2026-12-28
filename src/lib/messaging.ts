import { getChat, getOrCreateChat, insertMessage } from "./db";
import { SignalApiClient } from "./signalApi";
import type { SignalConfig } from "./store";
import type { Account, Chat, Message, SendResult } from "./types";

export interface SendOutcome {
  results: SendResult[];
  messages: Message[];
  chats: Chat[];
}

export async function sendAndStoreMessage(
  config: SignalConfig,
  account: Account,
  recipients: string[],
  message: string,
): Promise<SendOutcome> {
  const client = new SignalApiClient(config);
  const now = Date.now();
  const results: SendResult[] = [];
  const messages: Message[] = [];
  const chats: Chat[] = [];

  for (const recipient of recipients) {
    const chatType = recipient.startsWith("group.") ? "group" : "direct";
    const chat = await getOrCreateChat(account.id, recipient, chatType);
    const responses = await client.sendMessage(account.number, chat, message);
    const response = responses[0];
    const timestamp = response?.timestamp ?? now;
    const error = response?.error ?? null;

    const rawJson = JSON.stringify({
      local: true,
      account: account.number,
      recipient,
      message,
      timestamp,
      error,
    });

    const stored = await insertMessage({
      accountId: account.id,
      chatId: chat.id,
      signalTimestamp: timestamp,
      direction: "outgoing",
      sender: account.number,
      body: message,
      messageType: "text",
      failed: Boolean(error),
      rawJson,
    });

    if (stored) {
      const updatedChat = (await getChat(chat.id)) ?? chat;
      messages.push(stored);
      chats.push(updatedChat);
    }

    results.push({ recipient, timestamp, error });
  }

  return { results, messages, chats };
}
