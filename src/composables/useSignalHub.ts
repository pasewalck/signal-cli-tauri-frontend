import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { syncAccountChats } from "../lib/accountSync";
import {
  deleteMessageHistory,
  getChat,
  getNextMessageExpiry,
  insertMessage,
  listAccounts,
  listChats,
  listProfiles,
  markIncomingRead,
  purgeExpiredMessages,
  removeAccount as deleteAccount,
  setChatExpiration,
  updateMessageSendResult,
  vacuumDatabase,
} from "../lib/db";
import { ingestSignalFrame } from "../lib/ingest";
import {
  SignalApiClient,
  type ApiStatus,
  type SignalGroup,
} from "../lib/signalApi";
import { loadSignalConfig, type SignalConfig } from "../lib/store";
import type {
  Account,
  Chat,
  HistoryScope,
  ListenerStatus,
  Message,
} from "../lib/types";
import {
  disappearingUpdateMessage,
  errorMessage,
  normalizeGroupIdentifier,
} from "../lib/utils";
import { useAccounts } from "./useAccounts";
import { useChats } from "./useChats";
import { useMessages } from "./useMessages";
import { useProfiles } from "./useProfiles";
import { useSignalListeners } from "./useSignalListeners";
import { usePopupQueue } from "./usePopupQueue";

const MAX_EXPIRY_DELAY_MS = 60_000;
const CHAT_PAGE_SIZE = 50;
const GROUP_CACHE_TTL_MS = 5_000;

export function useSignalHub() {
  const config = ref<SignalConfig | null>(null);
  const popups = usePopupQueue();
  popups.reset(["warning"]);
  const connectionStatus = ref<Record<string, ListenerStatus>>({});
  const selectedAccountId = ref<number | null>(null);
  const selectedChatId = ref<number | null>(null);
  const selectedChat = ref<Chat | null>(null);
  const chatSearch = ref("");
  const hasMoreChats = ref(false);
  const loadingMoreChats = ref(false);
  const errors = ref<string[]>([]);

  function pushError(message: string): void {
    const trimmed = message.trim();
    if (!trimmed) return;
    errors.value = [
      ...errors.value.filter((item) => item != trimmed),
      trimmed,
    ].slice(-3);
  }

  function removeError(index: number): void {
    errors.value = errors.value.filter((_, itemIndex) => itemIndex !== index);
  }
  const apiStatus = ref<ApiStatus>("offline");
  const messageInput = ref("");
  const sending = ref(false);
  const expirationUpdating = ref(false);

  const {
    accounts,
    loading,
    upsertAccount,
    dropAccount,
    refreshAccounts,
  } = useAccounts();
  const {
    chats,
    setChats: setChatList,
    upsertChat: upsertChatList,
    appendChats,
    clearChats,
  } = useChats();

  function setChats(list: Chat[]): void {
    setChatList(list);
    if (selectedChatId.value !== null) {
      const selected = list.find((chat) => chat.id === selectedChatId.value);
      if (selected) selectedChat.value = selected;
    }
  }

  function upsertChat(chat: Chat): void {
    upsertChatList(chat);
    if (selectedChatId.value === chat.id) {
      selectedChat.value = chat;
    }
  }
  const {
    profiles,
    upsertProfileLocal,
    mergeProfiles,
    removeAccountProfiles,
    ensureProfileAvatar,
  } = useProfiles({ config });
  const {
    messages,
    hasOlderMessages,
    loadingOlderMessages,
    upsertMessage,
    clearMessages,
    loadChat,
    refreshLatest,
    loadOlderMessages,
  } = useMessages(selectedChatId, (e) => {
    pushError(errorMessage(e));
  });
  const ingestQueues = new Map<string, Promise<void>>();
  const groupCache = new Map<
    string,
    { expiresAt: number; promise: Promise<SignalGroup[]> }
  >();

  function enqueueIncomingFrame(accountNumber: string, frame: unknown): void {
    const previous = ingestQueues.get(accountNumber) ?? Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(() => handleIncomingFrame(accountNumber, frame))
      .catch((e) => {
        pushError(errorMessage(e));
      });
    ingestQueues.set(accountNumber, next);
    void next.finally(() => {
      if (ingestQueues.get(accountNumber) === next) {
        ingestQueues.delete(accountNumber);
      }
    });
  }

  function loadSignalGroups(
    account: Account,
    currentConfig: SignalConfig,
  ): Promise<SignalGroup[]> {
    const key = `${account.id}:${currentConfig.apiUrl}`;
    const cached = groupCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.promise;
    }
    const promise = new SignalApiClient(currentConfig).getSignalGroups(
      account.number,
    );
    const entry = {
      expiresAt: Date.now() + GROUP_CACHE_TTL_MS,
      promise,
    };
    groupCache.set(key, entry);
    void promise.catch(() => {
      if (groupCache.get(key) === entry) groupCache.delete(key);
    });
    return promise;
  }

  const { startListener, stopListener, stopAllListeners, startAllListeners } =
    useSignalListeners({
      config,
      connectionStatus,
      onFrame: (accountNumber, frame) => {
        enqueueIncomingFrame(accountNumber, frame);
      },
      onError: (message) => {
        pushError(message);
      },
      isHealthy: () => apiStatus.value === "online",
    });

  const selectedAccount = computed(
    () =>
      accounts.value.find(
        (account) => account.id === selectedAccountId.value,
      ) ?? null,
  );
  function handleAccountUpdated(account: Account): void {
    upsertAccount(account);
  }

  const HEALTH_CHECK_INTERVAL_MS = 10_000;
  let healthTimer: number | undefined;
  let healthCheckInFlight: Promise<ApiStatus> | null = null;

  function closeAccountPopups(): void {
    for (const name of [
      "register",
      "account-settings",
      "add-device",
      "update-profile",
      "username",
      "account-type",
      "chat-settings",
    ] as const) {
      popups.close(name);
    }
  }

  function apiStatusError(status: ApiStatus): string {
    switch (status) {
      case "unauthorized":
        return "Signal API authorization failed (401 Unauthorized). Check the API token.";
      case "invalid":
        return "Signal API configuration is invalid.";
      default:
        return "Signal API is offline.";
    }
  }

  async function updateApiHealth(): Promise<ApiStatus> {
    const currentConfig = config.value;
    if (!currentConfig) {
      apiStatus.value = "invalid";
      stopAllListeners();
      closeAccountPopups();
      return "invalid";
    }
    if (healthCheckInFlight) return healthCheckInFlight;

    const previous = apiStatus.value;
    healthCheckInFlight = (async () => {
      const status = await new SignalApiClient(currentConfig).checkStatus();
      apiStatus.value = status;
      if (status !== "online") {
        pushError(apiStatusError(status));
      } else if (previous !== "online") {
        try {
          startAllListeners(accounts.value);
        } catch (e) {
          pushError(errorMessage(e));
        }
      }
      return status;
    })();

    try {
      return await healthCheckInFlight;
    } finally {
      healthCheckInFlight = null;
    }
  }

  async function ensureApiOnline(): Promise<void> {
    const status = await updateApiHealth();
    if (status !== "online") {
      throw new Error(apiStatusError(status));
    }
  }

  function clearHealthTimer(): void {
    if (healthTimer !== undefined) {
      window.clearInterval(healthTimer);
      healthTimer = undefined;
    }
  }

  let chatRequest = 0;
  let chatOffset = 0;
  let chatSearchTimer: number | undefined;

  async function syncSelectedChat(list: Chat[]): Promise<void> {
    if (selectedChatId.value === null) {
      selectedChat.value = null;
      return;
    }
    const loaded = list.find((chat) => chat.id === selectedChatId.value);
    if (loaded) {
      selectedChat.value = loaded;
      return;
    }
    try {
      const fresh = await getChat(selectedChatId.value);
      if (fresh) selectedChat.value = fresh;
    } catch (e) {
      console.error("Could not refresh selected chat");
    }
  }

  async function reloadChats(query = chatSearch.value): Promise<Chat[]> {
    const accountId = selectedAccountId.value;
    const request = ++chatRequest;
    if (accountId === null) {
      setChats([]);
      hasMoreChats.value = false;
      loadingMoreChats.value = false;
      chatOffset = 0;
      return [];
    }
    try {
      const rows = await listChats(accountId, {
        search: query,
        limit: CHAT_PAGE_SIZE + 1,
      });
      if (request !== chatRequest || selectedAccountId.value !== accountId) {
        return [];
      }
      const hasMore = rows.length > CHAT_PAGE_SIZE;
      const page = hasMore ? rows.slice(0, CHAT_PAGE_SIZE) : rows;
      chatOffset = page.length;
      hasMoreChats.value = hasMore;
      setChats(page);
      await syncSelectedChat(page);
      return page;
    } catch (e) {
      pushError(errorMessage(e));
      return [];
    }
  }

  async function loadMoreChats(): Promise<void> {
    const accountId = selectedAccountId.value;
    if (
      accountId === null ||
      loadingMoreChats.value ||
      !hasMoreChats.value
    ) {
      return;
    }
    const request = chatRequest;
    loadingMoreChats.value = true;
    try {
      const rows = await listChats(accountId, {
        search: chatSearch.value,
        limit: CHAT_PAGE_SIZE + 1,
        offset: chatOffset,
      });
      if (request !== chatRequest || selectedAccountId.value !== accountId) {
        return;
      }
      const hasMore = rows.length > CHAT_PAGE_SIZE;
      const page = hasMore ? rows.slice(0, CHAT_PAGE_SIZE) : rows;
      chatOffset += page.length;
      hasMoreChats.value = hasMore;
      appendChats(page);
    } catch (e) {
      pushError(errorMessage(e));
    } finally {
      loadingMoreChats.value = false;
    }
  }

  let expiryTimer: number | undefined;

  function clearExpiryTimer(): void {
    if (expiryTimer !== undefined) {
      window.clearTimeout(expiryTimer);
      expiryTimer = undefined;
    }
  }

  async function purgeExpired(): Promise<void> {
    try {
      const deleted = await purgeExpiredMessages();
      if (deleted.length === 0) return;
      const deletedIds = new Set(deleted.map((message) => message.id));
      if (messages.value.some((message) => deletedIds.has(message.id))) {
        messages.value = messages.value.filter(
          (message) => !deletedIds.has(message.id),
        );
      }
      if (selectedAccountId.value !== null) {
        await reloadChats();
      }
      await refreshAccounts();
    } catch (e) {
      console.error("Could not purge expired messages");
    }
  }

  async function scheduleExpiry(): Promise<void> {
    clearExpiryTimer();
    try {
      const next = await getNextMessageExpiry();
      if (next === null) return;
      const delay = Math.max(
        0,
        Math.min(next - Date.now() + 50, MAX_EXPIRY_DELAY_MS),
      );
      expiryTimer = window.setTimeout(() => {
        expiryTimer = undefined;
        void purgeExpired().then(() => scheduleExpiry());
      }, delay);
    } catch (e) {
      console.error("Could not schedule message expiry");
    }
  }

  async function acknowledgeChat(account: Account, chat: Chat): Promise<void> {
    try {
      const unread = await markIncomingRead(chat.id);
      if (unread.length === 0) return;

      if (selectedChatId.value === chat.id) {
        for (const message of unread) upsertMessage(message);
      }
      const [updatedChat, freshAccounts] = await Promise.all([
        getChat(chat.id),
        listAccounts(),
      ]);
      if (updatedChat && selectedAccountId.value === account.id) {
        upsertChat(updatedChat);
      }
      accounts.value = freshAccounts;

      if (chat.chatType === "group" && chat.removedFromGroup) return;
      const currentConfig = config.value;
      if (!currentConfig) return;
      const client = new SignalApiClient(currentConfig);
      for (const message of unread) {
        try {
          await client.sendReceipt(
            account.number,
            message.sender ?? chat.identifier,
            "read",
            message.signalTimestamp,
          );
        } catch {
          console.warn("Could not send read receipt");
        }
      }
    } catch (e) {
      console.error("Could not acknowledge incoming messages");
    }
  }

  async function selectAccount(accountId: number): Promise<void> {
    selectedAccountId.value = accountId;
    selectedChatId.value = null;
    selectedChat.value = null;
    clearMessages();
    clearChats();
    try {
      chatSearch.value = "";
      const [chatList, profileList] = await Promise.all([
        reloadChats(""),
        listProfiles(accountId),
      ]);
      mergeProfiles(profileList);
      const account = accounts.value.find((item) => item.id === accountId);
      if (account) {
        for (const profile of profileList) {
          void ensureProfileAvatar(account, profile);
        }
      }
      if (chatList.length > 0) {
        await selectChat(chatList[0].id);
      }
    } catch (e) {
      pushError(errorMessage(e));
    }
  }

  async function selectChat(chatId: number): Promise<void> {
    selectedChatId.value = chatId;
    const known = chats.value.find((item) => item.id === chatId) ?? null;
    if (known) {
      selectedChat.value = known;
    } else {
      try {
        selectedChat.value = await getChat(chatId);
      } catch (e) {
        pushError(errorMessage(e));
      }
    }
    try {
      await loadChat(chatId);
    } catch (e) {
      pushError(errorMessage(e));
      return;
    }
    if (selectedChatId.value !== chatId) return;

    const account = selectedAccount.value;
    const chat = selectedChat.value;
    if (account && chat) {
      void acknowledgeChat(account, chat);
    }
  }

  async function initializeAccountChats(account: Account): Promise<void> {
    const currentConfig = config.value;
    if (!currentConfig) return;
    const { profiles: profileList, errors } = await syncAccountChats(
      currentConfig,
      account,
    );
    for (const error of errors) pushError(error);
    for (const profile of profileList) {
      void ensureProfileAvatar(account, profile);
    }
    if (selectedAccountId.value === account.id) {
      await reloadChats();
    }
  }

  async function handleConfigSaved(saved: SignalConfig): Promise<void> {
    config.value = saved;
    popups.close("settings");
    stopAllListeners();
    apiStatus.value = "offline";
    const status = await updateApiHealth();
    if (status !== "online") {
      pushError(apiStatusError(status));
    }
  }

  async function handleRegistered(account: Account): Promise<void> {
    popups.close("register");
    upsertAccount(account);
    await selectAccount(account.id);
    if (config.value) {
      try {
        await ensureApiOnline();
        startListener(account.number);
        void initializeAccountChats(account).catch((e) => {
          pushError(errorMessage(e));
        });
      } catch (e) {
        pushError(errorMessage(e));
      }
    }
  }

  async function handleIncomingFrame(
    accountNumber: string,
    frame: unknown,
  ): Promise<void> {
    const account = accounts.value.find(
      (item) => item.number === accountNumber,
    );
    if (!account) return;

    let sawMessage = false;
    let hasExpiringMessage = false;
    let activeChatTouched = false;
    let frameHadError = false;
    const readChatIds = new Set<number>();

    const applyResult = (result: {
      chat?: Chat;
      message?: Message | null;
      profile?: import("../lib/types").Profile | null;
      updatedMessages?: Message[];
    }): void => {
      if (result.profile) {
        upsertProfileLocal(result.profile);
        void ensureProfileAvatar(account, result.profile);
      }
      if (result.chat && result.message) sawMessage = true;
      if (result.message?.expiresAt != null) hasExpiringMessage = true;
      if (
        result.chat &&
        result.chat.id === selectedChatId.value
      ) {
        activeChatTouched = true;
      }
      if (result.message && result.message.chatId === selectedChatId.value) {
        activeChatTouched = true;
      }
      if (
        result.chat &&
        selectedAccountId.value === account.id
      ) {
        upsertChat(result.chat);
      }
      if (result.message) {
        upsertMessage(result.message);
        if (
          result.message.direction === "incoming" &&
          result.message.chatId === selectedChatId.value &&
          result.chat &&
          selectedAccountId.value === account.id
        ) {
          void acknowledgeChat(account, result.chat);
        }
      }
      for (const updated of result.updatedMessages ?? []) {
        if (updated.chatId === selectedChatId.value) {
          activeChatTouched = true;
          upsertMessage(updated);
        }
        if (updated.direction === "incoming" && updated.isRead) {
          readChatIds.add(updated.chatId);
        }
      }
    };

    const currentConfig = config.value;
    const resolveGroup = async (identifier: string) => {
      if (!currentConfig) return null;
      try {
        const groups = await loadSignalGroups(account, currentConfig);
        const group = groups.find((item) => {
          if (!item.id) return false;
          return (
            normalizeGroupIdentifier(item.id) === identifier ||
            (item.internal_id
              ? normalizeGroupIdentifier(item.internal_id) === identifier
              : false)
          );
        });
        if (!group) {
          return { name: null, members: [], found: false };
        }
        return {
          name: group.name ?? null,
          members: Array.isArray(group.members) ? group.members : [],
          found: true,
        };
      } catch (e) {
        console.warn("Could not resolve Signal group");
        return null;
      }
    };

    try {
      await ingestSignalFrame(account, frame, {
        resolveGroup,
        onResult: applyResult,
        onError: (error) => {
          frameHadError = true;
          pushError(`Could not process incoming message: ${errorMessage(error)}`);
          console.error("Could not ingest Signal envelope");
        },
      });
    } catch (e) {
      frameHadError = true;
      pushError(`Could not process incoming message: ${errorMessage(e)}`);
      console.error("Could not ingest Signal frame");
    } finally {
      try {
        if (selectedAccountId.value === account.id) {
          for (const chatId of readChatIds) {
            const chat = await getChat(chatId);
            if (chat) upsertChat(chat);
          }
        }
        if (
          (activeChatTouched || frameHadError) &&
          selectedChatId.value !== null
        ) {
          await refreshLatest(selectedChatId.value);
        }
        if (sawMessage || readChatIds.size > 0) {
          void refreshAccounts();
        }
        if (hasExpiringMessage) {
          void scheduleExpiry();
        }
      } catch (e) {
        console.error("Could not finalize incoming frame");
      }
    }
  }

  async function deleteHistory(scope: HistoryScope): Promise<void> {
    try {
      if (scope === "chat") {
        const chat = selectedChat.value;
        if (!chat) return;
        await deleteMessageHistory("chat", { chatId: chat.id });
        clearMessages();
        const updatedChat = await getChat(chat.id);
        if (updatedChat) upsertChat(updatedChat);
      } else if (scope === "account") {
        const account = selectedAccount.value;
        if (!account) return;
        await deleteMessageHistory("account", { accountId: account.id });
        clearMessages();
        if (selectedAccountId.value === account.id) {
          await reloadChats();
        }
      } else {
        await deleteMessageHistory("all");
        clearMessages();
        if (selectedAccountId.value !== null) {
          await reloadChats();
        }
      }
      await refreshAccounts();
    } catch (e) {
      pushError(errorMessage(e));
    }
  }

  async function removeAccount(accountId: number): Promise<void> {
    const account = accounts.value.find((item) => item.id === accountId);
    if (!account) return;
    try {
      stopListener(account.number);
      await deleteAccount(accountId);
    } catch (e) {
      pushError(errorMessage(e));
      return;
    }
    dropAccount(accountId);
    delete connectionStatus.value[account.number];
    connectionStatus.value = { ...connectionStatus.value };
    removeAccountProfiles(accountId);
    if (selectedAccountId.value === accountId) {
      clearChats();
      clearMessages();
      selectedChatId.value = null;
      selectedChat.value = null;
      selectedAccountId.value = null;
      if (accounts.value.length > 0) {
        await selectAccount(accounts.value[0].id);
      }
    }
  }

  async function sendCurrent(): Promise<void> {
    const account = selectedAccount.value;
    const chat = selectedChat.value;
    const text = messageInput.value.trim();
    if (!account || !chat || !text || sending.value) return;
    if (chat.chatType === "group" && chat.removedFromGroup) {
      pushError("You were removed from this group.");
      return;
    }
    if (!config.value) {
      popups.open("settings", { queue: true });
      return;
    }

    sending.value = true;
    let pendingMessage: Message | null = null;
    try {
      if (apiStatus.value !== "online") {
        throw new Error(apiStatusError(apiStatus.value));
      }

      const latestTimestamp =
        messages.value[messages.value.length - 1]?.signalTimestamp ?? 0;
      const localTimestamp = Math.max(Date.now(), latestTimestamp + 1);
      const expiresAt =
        chat.expirationTime && chat.expirationTime > 0
          ? localTimestamp + chat.expirationTime * 1000
          : null;

      pendingMessage = await insertMessage({
        accountId: account.id,
        chatId: chat.id,
        signalTimestamp: localTimestamp,
        direction: "outgoing",
        sender: account.number,
        body: text,
        messageType: "text",
        failed: false,
        expiresAt,
      });
      if (!pendingMessage) {
        throw new Error("Could not create outgoing message.");
      }

      messageInput.value = "";
      upsertMessage(pendingMessage);
      if (pendingMessage.expiresAt != null) {
        void scheduleExpiry();
      }
      const pendingChat = await getChat(chat.id);
      if (pendingChat) upsertChat(pendingChat);

      const responses = await new SignalApiClient(config.value).sendMessage(
        account.number,
        chat,
        text,
      );
      const response = responses[0];
      const serverTimestamp = response?.timestamp ?? localTimestamp;
      const error = response?.error ?? null;

      const updated = await updateMessageSendResult(
        pendingMessage.id,
        serverTimestamp,
        Boolean(error),
      );
      if (updated) {
        upsertMessage(updated);
        const updatedChat = await getChat(chat.id);
        if (updatedChat) upsertChat(updatedChat);
      }
      if (error) {
        pushError(`Message to ${chat.identifier} failed: ${error}`);
      }
    } catch (e) {
      const message = errorMessage(e);
      if (pendingMessage) {
        try {
          const updated = await updateMessageSendResult(
            pendingMessage.id,
            pendingMessage.signalTimestamp,
            true,
          );
          if (updated) {
            upsertMessage(updated);
            const updatedChat = await getChat(pendingMessage.chatId);
            if (updatedChat) upsertChat(updatedChat);
          }
        } catch (updateError) {
          console.error("Could not mark message as failed");
        }
      }
      pushError(message);
    } finally {
      sending.value = false;
    }
  }

  async function updateChatExpiration(seconds: number): Promise<void> {
    const account = selectedAccount.value;
    const chat = selectedChat.value;
    if (!account || !chat || expirationUpdating.value) return;
    if (chat.chatType === "group" && chat.removedFromGroup) {
      pushError("You were removed from this group.");
      return;
    }
    if (!config.value) {
      popups.open("settings", { queue: true });
      return;
    }
    if (apiStatus.value !== "online") {
      pushError(apiStatusError(apiStatus.value));
      return;
    }

    expirationUpdating.value = true;
    try {
      const client = new SignalApiClient(config.value);
      if (chat.chatType === "group") {
        await client.updateGroupExpiration(
          account.number,
          chat.identifier,
          seconds,
        );
      } else {
        await client.updateContactExpiration(
          account.number,
          chat.identifier,
          seconds,
        );
      }
      await setChatExpiration(chat.id, seconds);
      const latestTimestamp =
        selectedChatId.value === chat.id
          ? (messages.value[messages.value.length - 1]?.signalTimestamp ?? 0)
          : 0;
      const systemTimestamp = Math.max(Date.now(), latestTimestamp + 1);
      const systemMessage = await insertMessage({
        accountId: account.id,
        chatId: chat.id,
        signalTimestamp: systemTimestamp,
        direction: "outgoing",
        sender: account.number,
        body: disappearingUpdateMessage(seconds),
        messageType: "system",
        failed: false,
        expiresAt: null,
        isRead: true,
      });
      if (systemMessage && selectedChatId.value === chat.id) {
        upsertMessage(systemMessage);
      }
      const updatedChat = await getChat(chat.id);
      if (updatedChat) upsertChat(updatedChat);
    } catch (e) {
      pushError(
        `Could not update disappearing messages: ${errorMessage(e)}`,
      );
    } finally {
      expirationUpdating.value = false;
    }
  }

  watch(chatSearch, (query) => {
    if (chatSearchTimer !== undefined) {
      window.clearTimeout(chatSearchTimer);
    }
    chatSearchTimer = window.setTimeout(() => {
      chatSearchTimer = undefined;
      void reloadChats(query);
    }, 200);
  });

  onMounted(async () => {
    loading.value = true;
    try {
      config.value = await loadSignalConfig();
      accounts.value = await listAccounts();
      await purgeExpired();
      try {
        await vacuumDatabase();
      } catch {
        console.error("Could not vacuum database");
      }
      if (accounts.value.length > 0) {
        await selectAccount(accounts.value[0].id);
      }
      if (!config.value) {
        apiStatus.value = "invalid";
        popups.open("settings", { queue: true });
      } else {
        const status = await updateApiHealth();
        if (status !== "online") {
          pushError(apiStatusError(status));
        }
      }
    } catch (e) {
      pushError(errorMessage(e));
      if (!config.value) popups.open("settings", { queue: true });
    } finally {
      loading.value = false;
      void scheduleExpiry();
      if (healthTimer === undefined) {
        healthTimer = window.setInterval(() => {
          void updateApiHealth();
        }, HEALTH_CHECK_INTERVAL_MS);
      }
    }
  });

  onUnmounted(() => {
    clearExpiryTimer();
    clearHealthTimer();
    stopAllListeners();
    if (chatSearchTimer !== undefined) {
      window.clearTimeout(chatSearchTimer);
      chatSearchTimer = undefined;
    }
  });

  return {
    config,
    activePopup: popups.active,
    openPopup: popups.open,
    closePopup: popups.close,
    accounts,
    chats,
    messages,
    profiles,
    connectionStatus,
    apiStatus,
    selectedAccountId,
    selectedChatId,
    hasOlderMessages,
    loadingOlderMessages,
    loading,
    errors,
    removeError,
    messageInput,
    sending,
    expirationUpdating,
    selectedAccount,
    selectedChat,
    chatSearch,
    hasMoreChats,
    loadingMoreChats,
    selectAccount,
    selectChat,
    loadMoreChats,
    loadOlderMessages,
    handleConfigSaved,
    handleRegistered,
    handleAccountUpdated,
    removeAccount,
    deleteHistory,
    sendCurrent,
    updateChatExpiration,
  };
}
