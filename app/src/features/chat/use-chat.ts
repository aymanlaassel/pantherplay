import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  ChatPermissionError, compareMessages, compareTimestamps, getConversation, getMessage, getMessages,
  markRead, sendMessage, subscribeToMessages, type ChatConversation, type Message,
} from '@/api/chat';
import { onAuthChange } from '@/lib/auth';

type ChatState =
  | { status: 'loading' | 'missing' | 'error' }
  | { status: 'ready'; conversation: ChatConversation; messages: Message[]; live: boolean };

type ChatActions = {
  retry: (clear?: boolean) => void;
  displayed: (ids: string[]) => void;
  send: (body: string) => Promise<boolean>;
};

function mergeMessages(messages: Message[], incoming: Message[]): Message[] {
  const byId = new Map(messages.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort(compareMessages);
}

export function useChat(id: string) {
  const [chat, setChat] = useState<ChatState>({ status: 'loading' });
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const actions = useRef<ChatActions | null>(null);

  useFocusEffect(useCallback(() => {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
      setChat({ status: 'missing' });
      return;
    }
    let active = true;
    let foreground = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    let connected = false;
    let stop: (() => void) | undefined;
    let revision = 0;
    let syncing = false;
    let sendingNow = false;
    let writingRead = false;
    let conversation: ChatConversation | null = null;
    let sessionUserId: string | undefined;
    let messages: Message[] = [];
    const pending = new Set<string>();
    const visible = new Set<string>();

    const publish = () => {
      if (active && conversation) {
        setChat({ status: 'ready', conversation, messages, live: connected && !syncing });
      }
    };
    const clear = (status: 'loading' | 'missing' | 'error') => {
      revision++;
      conversation = null;
      messages = [];
      visible.clear();
      pending.clear();
      syncing = false;
      setChat({ status });
    };
    const unavailable = () => {
      connected = false;
      stop?.();
      stop = undefined;
      clear('missing');
    };

    const updateRead = async () => {
      if (!active || !foreground || !connected || syncing || writingRead || !conversation) return;
      let through = conversation.lastReadAt;
      for (let index = 0; index < messages.length;) {
        const timestamp = messages[index].createdAt;
        let end = index + 1;
        while (end < messages.length && compareTimestamps(messages[end].createdAt, timestamp) === 0) end++;
        if (compareTimestamps(timestamp, through) > 0) {
          if (!messages.slice(index, end).every((message) => visible.has(message.id))) break;
          through = timestamp;
        }
        index = end;
      }
      if (through === conversation.lastReadAt) return;

      const attempt = revision;
      writingRead = true;
      let saved = false;
      try {
        await markRead(id, through);
        if (attempt === revision && conversation && compareTimestamps(through, conversation.lastReadAt) > 0) {
          conversation = { ...conversation, lastReadAt: through };
        }
        saved = true;
      } catch (error) {
        if (active && attempt === revision && error instanceof ChatPermissionError) unavailable();
      } finally {
        writingRead = false;
        if (saved) void updateRead();
      }
    };

    const reconcile = async (snapshot: boolean) => {
      if (!active || syncing || !foreground || (!snapshot && !conversation)) return;
      syncing = true;
      const attempt = revision;
      const current = () => active && attempt === revision;
      try {
        if (snapshot) {
          const detail = await getConversation(id);
          if (!current()) return;
          if (!detail || (sessionUserId && sessionUserId !== detail.userId)) {
            unavailable();
            return;
          }
          const history = await getMessages(id);
          if (!current()) return;
          conversation = detail;
          messages = history;
        }
        while (pending.size > 0 && current()) {
          const ids = [...pending];
          pending.clear();
          const rows = await Promise.all(ids.map((messageId) => getMessage(id, messageId)));
          if (!current()) return;
          messages = mergeMessages(messages, rows.filter((row): row is Message => row !== null));
        }
      } catch (error) {
        if (!current()) return;
        if (error instanceof ChatPermissionError) unavailable();
        else if (!conversation) clear('error');
        else {
          connected = false;
          publish();
        }
      } finally {
        if (current()) {
          syncing = false;
          publish();
          void updateRead();
        }
      }
    };

    const refresh = (clearHistory = false) => {
      if (clearHistory) clear('loading');
      else {
        revision++;
        syncing = false;
      }
      void reconcile(true);
    };
    const listen = () => {
      stop?.();
      connected = false;
      let listening = true;
      const unsubscribe = subscribeToMessages(id, (messageId) => {
        if (!active || !listening) return;
        pending.add(messageId);
        void reconcile(false);
      }, (online) => {
        if (!active || !listening) return;
        connected = online;
        if (online) refresh();
        else publish();
      });
      stop = () => {
        listening = false;
        unsubscribe();
      };
    };

    setChat({ status: 'loading' });
    setSending(false);
    setSendError(null);
    listen();
    if (!syncing) void reconcile(true);
    const appState = AppState.addEventListener('change', (state) => {
      const wasForeground = foreground;
      foreground = state === 'active';
      if (foreground && !wasForeground) refresh(true);
    });
    // RLS can change without emitting a message event (for example, when a
    // game host blocks a member). Revalidate while the screen is idle.
    const accessCheck = setInterval(() => {
      if (foreground && conversation && !syncing && !sendingNow) void reconcile(true);
    }, 60_000);
    const stopAuth = onAuthChange((session) => {
      const userId = session?.user.id;
      const previousUserId = sessionUserId ?? conversation?.userId;
      if (!userId || (previousUserId && userId !== previousUserId)) {
        unavailable();
      }
      sessionUserId = userId;
    });
    actions.current = {
      retry: (clearHistory = false) => {
        if (!connected) listen();
        refresh(clearHistory);
      },
      displayed: (ids) => {
        if (!foreground) return;
        for (const messageId of ids) visible.add(messageId);
        void updateRead();
      },
      send: async (body) => {
        if (sendingNow || !active || !foreground || !conversation) return false;
        sendingNow = true;
        setSending(true);
        setSendError(null);
        const userId = conversation.userId;
        const attempt = revision;
        try {
          const message = await sendMessage(id, body);
          if (!active) return false;
          if (conversation?.userId === userId) {
            if (attempt === revision) {
              messages = mergeMessages(messages, [message]);
              publish();
            }
            if (attempt !== revision || syncing) {
              pending.add(message.id);
              void reconcile(false);
            }
          }
          return true;
        } catch (error) {
          if (active && conversation?.userId === userId) {
            if (error instanceof ChatPermissionError) unavailable();
            else {
              setSendError('Couldn’t confirm delivery. Check the conversation before sending again.');
              refresh();
            }
          }
          return false;
        } finally {
          sendingNow = false;
          if (active) setSending(false);
        }
      },
    };

    return () => {
      active = false;
      actions.current = null;
      stop?.();
      stopAuth();
      clearInterval(accessCheck);
      appState.remove();
    };
  }, [id]));

  const retry = useCallback((clear?: boolean) => actions.current?.retry(clear), []);
  const displayed = useCallback((ids: string[]) => actions.current?.displayed(ids), []);
  const send = (body: string) => actions.current?.send(body);
  return { chat, sending, sendError, retry, displayed, send };
}
