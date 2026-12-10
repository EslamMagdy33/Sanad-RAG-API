import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import {
  BookOpen,
  Copy,
  FileSearch,
  History,
  ListChecks,
  MessageSquarePlus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { ApiError } from "../api/client";
import { streamQuery, type ChatEvent, type Source } from "../api/chat";
import { listDocuments, type DocumentDto } from "../api/documents";
import { errorKey, messageKeyForCode } from "../api/errors";
import { useI18n } from "../i18n/LanguageContext";
import { useAuth } from "../auth/AuthContext";
import { chatsKey, removeLegacyChatKeys } from "../chat/chatStorage";
import type { MessageKey } from "../i18n/messages";
import { useToast } from "../components/Toast";
import { Markdown } from "../components/Markdown";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { formatDate } from "../utils/format";

const MAX_QUESTION_CHARS = 1000;
const POLL_MS = 3000;
/** بعد المدة دي من غير رد، نقول للمستخدم إن الرد أخد وقت أكتر */
const SLOW_MS = 8000;
/** بعد المدة دي نوقف الانتظار ونعرض سبب واضح */
const TIMEOUT_MS = 45000;
const MAX_SAVED_MESSAGES = 60;

const SUGGESTIONS: { key: MessageKey; icon: LucideIcon }[] = [
  { key: "chat.suggestion1", icon: ListChecks },
  { key: "chat.suggestion2", icon: FileSearch },
  { key: "chat.suggestion3", icon: BookOpen },
];

type Feedback = "up" | "down";

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  question?: string;
  sources?: Source[];
  insufficient?: boolean;
  pending?: boolean;
  slow?: boolean;
  local?: boolean;
  stopped?: boolean;
  error?: string | null;
  feedback?: Feedback;
};

type Conversation = {
  id: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
};

type ChatStore = {
  conversations: Conversation[];
  activeId: string;
};

function newConversation(messages: Message[] = []): Conversation {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), createdAt: now, updatedAt: now, messages };
}

function cleanMessages(list: Message[]): Message[] {
  return list.map((m) => ({ ...m, pending: false, slow: false }));
}

/** بيحمّل محادثات الحساب الحالي فقط */
function loadStore(userId: string): ChatStore {
  try {
    const raw = localStorage.getItem(chatsKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw) as ChatStore;
      if (parsed.conversations && parsed.conversations.length > 0) {
        const conversations = parsed.conversations.map((c) => ({ ...c, messages: cleanMessages(c.messages) }));
        const activeId = conversations.some((c) => c.id === parsed.activeId) ? parsed.activeId : conversations[0].id;
        return { conversations, activeId };
      }
    }
  } catch {
    // لو البيانات المحفوظة تالفة، نبدأ من جديد
  }
  const conv = newConversation();
  return { conversations: [conv], activeId: conv.id };
}

/** السؤال القصير أو غير الواضح بيتقفل محلياً، من غير ما نبعته للباك */
function isTooShort(question: string): boolean {
  const words = question.split(/\s+/).filter(Boolean);
  return question.length < 6 || (words.length < 2 && question.length < 15);
}

function shortTitle(text: string): string {
  return text.length > 48 ? `${text.slice(0, 48)}…` : text;
}

function ChatPageInner({ userId }: { userId: string }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [params] = useSearchParams();
  const [docs, setDocs] = useState<DocumentDto[]>([]);
  const [documentId, setDocumentId] = useState(params.get("documentId") ?? "");
  const [input, setInput] = useState("");
  const [store, setStore] = useState<ChatStore>(() => loadStore(userId));

  // المفاتيح القديمة (من غير userId) بتتمسح عند أول دخول
  useEffect(() => {
    removeLegacyChatKeys();
  }, []);
  const [streaming, setStreaming] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pendingDeleteChat, setPendingDeleteChat] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const active = store.conversations.find((c) => c.id === store.activeId) ?? store.conversations[0];
  const messages = active.messages;

  const readyDocs = useMemo(() => docs.filter((d) => d.status === "Ready"), [docs]);
  const selectedDoc = docs.find((d) => d.id === documentId);
  const selectedNotReady = selectedDoc !== undefined && selectedDoc.status !== "Ready";
  const canSend =
    input.trim().length > 0 && input.length <= MAX_QUESTION_CHARS && !streaming && !selectedNotReady;
  const inFlight = docs.some((d) => d.status === "Pending" || d.status === "Processing");

  // تحميل المستندات مرة واحدة
  useEffect(() => {
    let cancelled = false;
    listDocuments()
      .then((list) => {
        if (!cancelled) setDocs(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // لو فيه مستند لسه بيتعالج، نحدّث الحالة كل 3 ثواني
  useEffect(() => {
    if (!inFlight) return;
    const id = window.setInterval(() => {
      listDocuments()
        .then(setDocs)
        .catch(() => {});
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [inFlight]);

  // لو الصفحة اتقفلت والرد لسه بيتكتب، نوقف الـ stream
  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // حفظ كل المحادثات على المتصفح (المحادثات الفاضية مش بتتحفظ، إلا اللي مفتوحة)
  useEffect(() => {
    try {
      const toSave: ChatStore = {
        activeId: store.activeId,
        conversations: store.conversations
          .filter((c) => c.messages.length > 0 || c.id === store.activeId)
          .map((c) => ({ ...c, messages: c.messages.filter((m) => !m.pending).slice(-MAX_SAVED_MESSAGES) })),
      };
      localStorage.setItem(chatsKey(userId), JSON.stringify(toSave));
    } catch {
      // المساحة خلصت: المحادثات هتفضل في الصفحة الحالية بس
    }
  }, [store]);

  function updateConversation(convId: string, fn: (c: Conversation) => Conversation) {
    setStore((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) => (c.id === convId ? fn(c) : c)),
    }));
  }

  function patchAssistant(convId: string, assistantId: string, fn: (m: Message) => Message) {
    updateConversation(convId, (c) => ({
      ...c,
      updatedAt: new Date().toISOString(),
      messages: c.messages.map((m) => (m.id === assistantId ? fn(m) : m)),
    }));
  }

  function applyEvent(convId: string, assistantId: string, event: ChatEvent) {
    switch (event.type) {
      case "token":
        patchAssistant(convId, assistantId, (m) => ({ ...m, text: m.text + event.text, slow: false }));
        break;
      case "sources":
        patchAssistant(convId, assistantId, (m) => ({ ...m, sources: event.sources }));
        break;
      case "insufficient":
        patchAssistant(convId, assistantId, (m) => ({ ...m, insufficient: true }));
        break;
      case "error":
        patchAssistant(convId, assistantId, (m) => ({
          ...m,
          pending: false,
          error: t(messageKeyForCode(event.code, "err.ai.unavailable")),
        }));
        break;
      case "done":
        patchAssistant(convId, assistantId, (m) => ({ ...m, pending: false }));
        break;
    }
  }

  /** بيبعت سؤال ويضيف الرد الجاي تحته في المحادثة الحالية */
  async function ask(question: string) {
    const convId = active.id;
    const assistantId = crypto.randomUUID();
    const controller = new AbortController();
    const state = { timedOut: false };

    setStreaming(true);
    updateConversation(convId, (c) => ({
      ...c,
      title: c.title ?? shortTitle(question),
      updatedAt: new Date().toISOString(),
      messages: [
        ...c.messages,
        { id: crypto.randomUUID(), role: "user", text: question },
        { id: assistantId, role: "assistant", text: "", pending: true, question },
      ],
    }));
    abortRef.current = controller;

    const slowTimer = window.setTimeout(() => {
      patchAssistant(convId, assistantId, (m) => ({ ...m, slow: true }));
    }, SLOW_MS);
    const hardTimer = window.setTimeout(() => {
      state.timedOut = true;
      controller.abort();
    }, TIMEOUT_MS);

    try {
      await streamQuery({
        question,
        documentId: documentId || undefined,
        signal: controller.signal,
        onEvent: (event) => applyEvent(convId, assistantId, event),
      });
    } catch (err) {
      if (state.timedOut) {
        patchAssistant(convId, assistantId, (m) => ({ ...m, error: t("chat.timeout") }));
      } else if (err instanceof DOMException && err.name === "AbortError") {
        patchAssistant(convId, assistantId, (m) => ({ ...m, stopped: true }));
      } else if (err instanceof ApiError && err.status === 401) {
        patchAssistant(convId, assistantId, (m) => ({ ...m, error: t("err.sessionExpired") }));
      } else {
        patchAssistant(convId, assistantId, (m) => ({ ...m, error: t(errorKey(err, "err.generic")) }));
      }
    } finally {
      window.clearTimeout(slowTimer);
      window.clearTimeout(hardTimer);
      patchAssistant(convId, assistantId, (m) => ({ ...m, pending: false, slow: false }));
      abortRef.current = null;
      setStreaming(false);
    }
  }

  /** رد محلي فوري بدون ما نبعت للباك (للأسئلة القصيرة) */
  function answerLocally(question: string, text: string) {
    const convId = active.id;
    updateConversation(convId, (c) => ({
      ...c,
      title: c.title ?? shortTitle(question),
      updatedAt: new Date().toISOString(),
      messages: [
        ...c.messages,
        { id: crypto.randomUUID(), role: "user", text: question },
        { id: crypto.randomUUID(), role: "assistant", text, local: true },
      ],
    }));
  }

  function send() {
    if (!canSend) return;
    const question = input.trim();
    setInput("");
    if (isTooShort(question)) {
      answerLocally(question, t("chat.tooShort"));
      return;
    }
    ask(question);
  }

  function stop() {
    abortRef.current?.abort();
  }

  /** محادثة جديدة: بتفتح شات فاضي، والقديم بيفضل محفوظ في القايمة */
  function newChat() {
    if (active.messages.length === 0) return;
    if (streaming) stop();
    const conv = newConversation();
    setStore((prev) => ({ conversations: [conv, ...prev.conversations], activeId: conv.id }));
    setHistoryOpen(false);
    toast.success(t("toast.cleared"));
  }

  function selectConversation(id: string) {
    setStore((prev) => ({ ...prev, activeId: id }));
    setHistoryOpen(false);
  }

  function deleteConversation(id: string) {
    if (streaming && active.id === id) stop();
    setStore((prev) => {
      const rest = prev.conversations.filter((c) => c.id !== id);
      if (rest.length === 0) {
        const conv = newConversation();
        return { conversations: [conv], activeId: conv.id };
      }
      return { conversations: rest, activeId: prev.activeId === id ? rest[0].id : prev.activeId };
    });
    toast.success(t("toast.chatDeleted"));
  }

  function setFeedback(id: string, value: Feedback) {
    patchAssistant(active.id, id, (m) => ({ ...m, feedback: m.feedback === value ? undefined : value }));
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("toast.copied"));
    } catch {
      toast.error(t("toast.copyFailed"));
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  // اختصار: Ctrl + / لمحادثة جديدة
  useEffect(() => {
    function onShortcut(e: globalThis.KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === "/") {
        e.preventDefault();
        newChat();
      }
    }
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  });

  function titleOf(c: Conversation): string {
    if (c.title) return shortTitle(c.title);
    const first = c.messages.find((m) => m.role === "user");
    return first ? shortTitle(first.text) : t("chat.untitled");
  }

  return (
    <>
      <ConfirmDialog
        open={pendingDeleteChat !== null}
        icon={Trash2}
        danger
        title={t("chat.deleteChatTitle")}
        text={t("chat.deleteChatText")}
        confirmLabel={t("confirm.yesDelete")}
        cancelLabel={t("confirm.cancel")}
        onCancel={() => setPendingDeleteChat(null)}
        onConfirm={() => {
          const id = pendingDeleteChat;
          setPendingDeleteChat(null);
          if (id) deleteConversation(id);
        }}
      />

      <div className="page-head">
        <div>
          <h1 className="page-title">{t("chat.title")}</h1>
          <p className="page-sub">{t("chat.sub")}</p>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={newChat}
          disabled={active.messages.length === 0}
          title={t("chat.newChatHint")}
        >
          <MessageSquarePlus size={16} /> {t("chat.newChat")}
        </button>
      </div>

      <div className={`chat-layout ${historyOpen ? "history-open" : ""}`}>
        <aside className="chat-history" aria-label={t("chat.history")}>
          <div className="history-head">{t("chat.history")}</div>
          {store.conversations.length === 0 ? (
            <p className="muted small">{t("chat.noHistory")}</p>
          ) : (
            <ul className="history-list">
              {store.conversations.map((c) => (
                <li key={c.id} className={`history-item ${c.id === active.id ? "is-active" : ""}`}>
                  <button type="button" className="history-open" onClick={() => selectConversation(c.id)}>
                    <span className="history-title">{titleOf(c)}</span>
                    <span className="history-date">{formatDate(c.updatedAt, lang)}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-icon history-del"
                    onClick={() => setPendingDeleteChat(c.id)}
                    aria-label={t("chat.deleteChat")}
                    title={t("chat.deleteChat")}
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="chat-main">
          <div className="card chat-shell">
            <div className="chat-toolbar">
              <button
                type="button"
                className="btn btn-outline btn-sm history-toggle"
                onClick={() => setHistoryOpen((o) => !o)}
                aria-expanded={historyOpen}
              >
                <History size={16} /> {t("chat.showHistory")}
              </button>
              <select className="select" value={documentId} onChange={(e) => setDocumentId(e.target.value)}>
                <option value="">{t("chat.allDocs")}</option>
                {readyDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {`\u2068${d.fileName}\u2069`}
                  </option>
                ))}
              </select>
            </div>

            <div className="chat-messages" ref={listRef}>
              {messages.length === 0 && (
                <div className="chat-welcome">
                  <div className="welcome-icon">
                    <Sparkles size={28} />
                  </div>
                  <h2 className="welcome-title">{t("chat.welcomeTitle")}</h2>
                  <p className="welcome-sub">{t("chat.empty")}</p>
                  <div className="chat-suggest-title">{t("chat.suggestionsTitle")}</div>
                  <div className="suggest-grid">
                    {SUGGESTIONS.map(({ key, icon: Icon }) => (
                      <button key={key} type="button" className="suggest-card" onClick={() => setInput(t(key))}>
                        <span className="sc-icon">
                          <Icon size={18} />
                        </span>
                        <span>{t(key)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="bubble bubble-user">
                    {m.text}
                  </div>
                ) : (
                  <div key={m.id} className="bubble bubble-bot">
                    {m.text ? (
                      <Markdown text={m.text} />
                    ) : m.pending ? (
                      <>
                        <span className="typing">
                          <span className="typing-dots" aria-hidden="true">
                            <i />
                            <i />
                            <i />
                          </span>
                          {t("chat.thinking")}
                        </span>
                        {m.slow && <div className="slow-note">{t("chat.slow")}</div>}
                      </>
                    ) : null}

                    {m.insufficient && (
                      <div className="insufficient">
                        <p>{t("chat.insufficient")}</p>
                        <p className="chat-tip">{t("chat.insufficientTip")}</p>
                      </div>
                    )}

                    {m.sources && m.sources.length > 0 && (
                      <div className="sources">
                        {m.sources.map((s, i) => (
                          <div key={`${s.documentId}-${s.page}-${i}`} className="source">
                            <div className="source-head">
                              <bdi className="en">{s.fileName}</bdi>
                              <span>{t("chat.page", { n: s.page })}</span>
                            </div>
                            <p className="source-snippet">{s.snippet}</p>
                            <button
                              type="button"
                              className="msg-btn"
                              onClick={() =>
                                copyText(`${s.fileName} - ${t("chat.page", { n: s.page })}\n${s.snippet}`)
                              }
                            >
                              <Copy size={13} /> {t("chat.copySource")}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {m.stopped && <div className="muted small">{t("chat.stopped")}</div>}

                    {m.error && (
                      <>
                        <div className="alert alert-error source-error">{m.error}</div>
                        {m.question && (
                          <div className="msg-actions">
                            <button
                              type="button"
                              className="msg-btn"
                              onClick={() => !streaming && ask(m.question as string)}
                              disabled={streaming}
                            >
                              <RotateCcw size={13} /> {t("chat.retry")}
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    {m.text && !m.pending && !m.local && (
                      <div className="msg-actions">
                        <button type="button" className="msg-btn" onClick={() => copyText(m.text)}>
                          <Copy size={13} /> {t("chat.copyAnswer")}
                        </button>
                        {m.question && (
                          <button
                            type="button"
                            className="msg-btn"
                            onClick={() => !streaming && ask(m.question as string)}
                            disabled={streaming}
                          >
                            <RotateCcw size={13} /> {t("chat.regenerate")}
                          </button>
                        )}
                        <button
                          type="button"
                          className={`msg-btn ${m.feedback === "up" ? "is-active" : ""}`}
                          onClick={() => setFeedback(m.id, "up")}
                          aria-pressed={m.feedback === "up"}
                          aria-label={t("chat.helpful")}
                          title={t("chat.helpful")}
                        >
                          <ThumbsUp size={13} />
                        </button>
                        <button
                          type="button"
                          className={`msg-btn ${m.feedback === "down" ? "is-active" : ""}`}
                          onClick={() => setFeedback(m.id, "down")}
                          aria-pressed={m.feedback === "down"}
                          aria-label={t("chat.notHelpful")}
                          title={t("chat.notHelpful")}
                        >
                          <ThumbsDown size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                ),
              )}
            </div>

            {selectedNotReady && <div className="chat-hint">{t("chat.notReadyHint")}</div>}

            <div className="composer">
              <textarea
                rows={1}
                value={input}
                maxLength={MAX_QUESTION_CHARS}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={t("chat.placeholder")}
                aria-label={t("chat.inputLabel")}
              />
              {streaming ? (
                <button
                  type="button"
                  className="btn btn-outline composer-send"
                  onClick={stop}
                  aria-label={t("chat.stop")}
                  title={t("chat.stop")}
                >
                  <Square size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary composer-send"
                  onClick={send}
                  disabled={!canSend}
                  aria-label={t("chat.send")}
                >
                  <Send size={18} />
                </button>
              )}
            </div>
            <div className={`char-count ${input.length > MAX_QUESTION_CHARS * 0.9 ? "is-near" : ""}`}>
              {input.length}/{MAX_QUESTION_CHARS}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/** بيغيّر الـ key بالـ userId، فلو حساب تاني دخل الـ state بتاع الحساب القديم بيتمسح من الذاكرة */
export function ChatPage() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  return <ChatPageInner key={userId} userId={userId} />;
}
