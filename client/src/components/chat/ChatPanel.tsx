import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { listMessages, sendMessage } from "../../api/messages";

import { listMembers } from "../../api/members";
import { getErrorMessage } from "../../api/client";
import { useAuth } from "../../hooks/useAuth";
import { socket } from "../../realtime/socket";

import type { Message, ProjectMember } from "../../types";
import {
  findMentionQuery,
  insertMention,
  splitMentions,
} from "../../utils/mentions";
import { filterByQuery, normalizeSearch } from "../../utils/searchText";

interface ChatPanelProps {
  projectId: string;
}

interface PresenceUser {
  id: string;
  name: string;
}

interface PresencePayload {
  projectId: string;
  users: PresenceUser[];
}

interface TypingPayload {
  projectId: string;
  userId: string;
  name: string;
  typing: boolean;
}

const MAX_SUGGESTIONS = 6;

function findCandidates(
  members: ProjectMember[],
  query: string,
): ProjectMember[] {
  const matched = /\s/.test(query)
    ? members.filter((m) =>
        normalizeSearch(m.user.name).startsWith(
          normalizeSearch(query) + (/\s$/.test(query) ? " " : ""),
        ),
      )
    : filterByQuery(members, (m) => m.user.name, query);
  return matched.slice(0, MAX_SUGGESTIONS);
}

export function ChatPanel({ projectId }: ChatPanelProps) {
  const { user } = useAuth();

  const [messages, setMessages] = useState<Message[]>([]);

  const [content, setContent] = useState("");

  const [loading, setLoading] = useState(true);

  const [sending, setSending] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const [onlineUsers, setOnlineUsers] = useState<PresenceUser[]>([]);

  const [typingUsers, setTypingUsers] = useState<PresenceUser[]>([]);

  const [members, setMembers] = useState<ProjectMember[]>([]);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);

  const typingStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const remoteTypingTimers = useRef(
    new Map<string, ReturnType<typeof setTimeout>>(),
  );

  // Gợi ý @nhắc tên
  const inputId = useId();
  const listId = `${inputId}-mentions`;
  const optionId = (userId: string) => `${inputId}-opt-${userId}`;

  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [composing, setComposing] = useState(false);
  const [dismissed, setDismissed] = useState<{
    start: number;
    query: string;
  } | null>(null);
  const [active, setActive] = useState<{ key: string; userId: string } | null>(
    null,
  );

  const pendingCaretRef = useRef<number | null>(null);

  const mention =
    focused && !composing ? findMentionQuery(content, caret) : null;

  const isDismissed =
    mention !== null &&
    dismissed?.start === mention.start &&
    dismissed.query === mention.query;

  const candidates =
    mention && !isDismissed ? findCandidates(members, mention.query) : [];

  const suggestionsOpen = candidates.length > 0;
  const queryKey = mention ? normalizeSearch(mention.query) : "";

  const activeId =
    active &&
    active.key === queryKey &&
    candidates.some((m) => m.userId === active.userId)
      ? active.userId
      : candidates[0]?.userId;

  const memberNames = members.map((m) => m.user.name);

  // Tải thành viên để gợi ý @tên và tô nổi tên
  useEffect(() => {
    const controller = new AbortController();

    async function loadMembers() {
      try {
        const result = await listMembers(projectId, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setMembers(result);
      } catch {
        if (!controller.signal.aborted) setMembers([]);
      }
    }

    void loadMembers();

    const onMembersChanged = (payload: { projectId: string }) => {
      if (payload.projectId === projectId) void loadMembers();
    };

    socket.on("member:joined", onMembersChanged);
    socket.on("member:removed", onMembersChanged);

    return () => {
      controller.abort();
      socket.off("member:joined", onMembersChanged);
      socket.off("member:removed", onMembersChanged);
    };
  }, [projectId]);

  useEffect(() => {
    if (suggestionsOpen && activeId) {
      document.getElementById(optionId(activeId))?.scrollIntoView({
        block: "nearest",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestionsOpen, activeId]);

  // Đưa con trỏ về sau tên vừa chèn
  useLayoutEffect(() => {
    if (pendingCaretRef.current !== null && inputRef.current) {
      inputRef.current.setSelectionRange(
        pendingCaretRef.current,
        pendingCaretRef.current,
      );
      pendingCaretRef.current = null;
    }
  }, [content]);

  function pickMember(member: ProjectMember) {
    if (!mention) return;

    const next = insertMention(content, mention.start, caret, member.user.name);

    if (next.text.length > 2000) return;

    pendingCaretRef.current = next.caret;
    setContent(next.text);
    setCaret(next.caret);
    setDismissed({
      start: mention.start,
      query: `${member.user.name} `,
    });
  }

  function handleMentionKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const imeBusy = e.nativeEvent.isComposing || e.keyCode === 229;

    if (!suggestionsOpen || !mention || imeBusy) {
      if (e.key === "Escape") e.stopPropagation();
      return;
    }

    const index = Math.max(
      0,
      candidates.findIndex((m) => m.userId === activeId),
    );

    const select = (i: number) => {
      setActive({
        key: queryKey,
        userId: candidates[(i + candidates.length) % candidates.length].userId,
      });
    };

    if (e.key === "ArrowDown") {
      e.preventDefault();
      select(index + 1);
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      select(index - 1);
      return;
    }

    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      pickMember(candidates[index]);
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setDismissed({
        start: mention.start,
        query: mention.query,
      });
    }
  }

  // Thêm message nếu chưa tồn tại
  function addMessage(message: Message) {
    setMessages((current) => {
      if (current.some((item) => item.id === message.id)) {
        return current;
      }

      return [...current, message];
    });
  }

  // Load lịch sử và đăng ký các event realtime
  useEffect(() => {
    const controller = new AbortController();
    const typingTimers = remoteTypingTimers.current;

    async function load() {
      try {
        setLoading(true);
        setError(null);

        const page = await listMessages(projectId, {
          signal: controller.signal,
        });

        if (controller.signal.aborted) {
          return;
        }

        setMessages([...page.items].reverse());
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }

        setError(getErrorMessage(err));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();

    const onMessageCreated = (message: Message) => {
      if (message.projectId !== projectId) {
        return;
      }

      addMessage(message);
    };

    const onPresenceUpdated = (payload: PresencePayload) => {
      if (payload.projectId !== projectId) {
        return;
      }

      setOnlineUsers(payload.users);
    };

    const onTyping = (payload: TypingPayload) => {
      if (payload.projectId !== projectId || payload.userId === user?.id) {
        return;
      }

      const oldTimer = remoteTypingTimers.current.get(payload.userId);

      if (oldTimer) {
        clearTimeout(oldTimer);

        remoteTypingTimers.current.delete(payload.userId);
      }

      if (!payload.typing) {
        setTypingUsers((current) =>
          current.filter((item) => item.id !== payload.userId),
        );

        return;
      }

      setTypingUsers((current) => {
        if (current.some((item) => item.id === payload.userId)) {
          return current;
        }

        return [
          ...current,
          {
            id: payload.userId,
            name: payload.name,
          },
        ];
      });

      // Tự xóa typing nếu mất event typing:false
      const timer = setTimeout(() => {
        setTypingUsers((current) =>
          current.filter((item) => item.id !== payload.userId),
        );

        remoteTypingTimers.current.delete(payload.userId);
      }, 3000);

      remoteTypingTimers.current.set(payload.userId, timer);
    };

    const onReconnect = () => {
      void load();
    };

    socket.on("message:created", onMessageCreated);

    socket.on("presence:updated", onPresenceUpdated);

    socket.on("chat:typing", onTyping);

    socket.on("connect", onReconnect);

    return () => {
      controller.abort();

      socket.off("message:created", onMessageCreated);

      socket.off("presence:updated", onPresenceUpdated);

      socket.off("chat:typing", onTyping);

      socket.off("connect", onReconnect);

      if (typingStopTimer.current) {
        clearTimeout(typingStopTimer.current);
      }

      for (const timer of typingTimers.values()) {
        clearTimeout(timer);
      }

      typingTimers.clear();

      socket.emit("chat:typing", {
        projectId,
        typing: false,
      });
    };
  }, [projectId, user?.id]);

  // Tự cuộn xuống tin nhắn mới nhất
  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages]);

  // Phát trạng thái đang nhập
  function handleContentChange(value: string) {
    setContent(value);

    if (typingStopTimer.current) {
      clearTimeout(typingStopTimer.current);

      typingStopTimer.current = null;
    }

    if (!value.trim()) {
      socket.emit("chat:typing", {
        projectId,
        typing: false,
      });

      return;
    }

    socket.emit("chat:typing", {
      projectId,
      typing: true,
    });

    typingStopTimer.current = setTimeout(() => {
      socket.emit("chat:typing", {
        projectId,
        typing: false,
      });

      typingStopTimer.current = null;
    }, 1200);
  }

  // Gửi tin nhắn và thêm response REST vào UI người gửi
  async function handleSubmit(event: FormEvent) {
    event.preventDefault();

    const text = content.trim();

    if (!text || sending) {
      return;
    }

    if (typingStopTimer.current) {
      clearTimeout(typingStopTimer.current);

      typingStopTimer.current = null;
    }

    socket.emit("chat:typing", {
      projectId,
      typing: false,
    });

    try {
      setSending(true);
      setError(null);

      const clientId = crypto.randomUUID();

      const message = await sendMessage(projectId, text, clientId);

      addMessage(message);

      setContent("");
      setCaret(0);
      setDismissed(null);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSending(false);
    }
  }

  const typingText =
    typingUsers.length > 0
      ? `${typingUsers.map((item) => item.name).join(", ")} đang nhập...`
      : null;

  return (
    <section
      style={{
        marginTop: 24,
        border: "1px solid var(--color-border)",
        borderRadius: 10,
        overflow: "hidden",
        background: "var(--color-surface)",
        color: "var(--color-text)",
      }}
    >
      <div
        style={{
          padding: 12,
          borderBottom: "1px solid var(--color-border)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
        }}
      >
        <strong>Chat dự án</strong>

        <span
          style={{
            fontSize: 12,
            color: "var(--color-text-muted)",
          }}
        >
          {onlineUsers.length} người online
        </span>
      </div>

      <div
        style={{
          height: 320,
          overflowY: "auto",
          padding: 12,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {loading && <p>Đang tải tin nhắn...</p>}

        {!loading && messages.length === 0 && <p>Chưa có tin nhắn.</p>}

        {messages.map((message) => {
          const mine = message.authorId === user?.id;

          return (
            <div
              key={message.id}
              style={{
                alignSelf: mine ? "flex-end" : "flex-start",
                maxWidth: "75%",
                padding: "8px 12px",
                borderRadius: 10,
                background: mine
                  ? "var(--color-primary-soft)"
                  : "var(--color-surface-muted)",
                color: "var(--color-text)",
              }}
            >
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  marginBottom: 4,
                  color: "var(--color-text-muted)",
                }}
              >
                {mine ? "Bạn" : message.author.name}
              </div>

              <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {splitMentions(message.content, memberNames).map(
                  (segment, index) =>
                    segment.type === "mention" ? (
                      <span
                        key={index}
                        style={{
                          color: "var(--color-primary-text)",
                          fontWeight: 600,
                        }}
                      >
                        {segment.value}
                      </span>
                    ) : (
                      segment.value
                    ),
                )}
              </div>

              <div
                style={{
                  fontSize: 11,
                  color: "var(--color-text-muted)",
                  marginTop: 4,
                }}
              >
                {new Date(message.createdAt).toLocaleTimeString("vi-VN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </div>
            </div>
          );
        })}

        <div ref={bottomRef} />
      </div>

      <div
        style={{
          minHeight: 24,
          padding: "2px 12px",
          fontSize: 12,
          color: "var(--color-text-muted)",
          fontStyle: "italic",
        }}
      >
        {typingText ?? ""}
      </div>

      {error && (
        <p
          style={{
            color: "var(--color-danger)",
            padding: "0 12px",
          }}
        >
          {error}
        </p>
      )}

      <form
        onSubmit={handleSubmit}
        style={{
          display: "flex",
          gap: 8,
          padding: 12,
          borderTop: "1px solid var(--color-border)",
        }}
      >
        <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={suggestionsOpen}
            aria-controls={suggestionsOpen ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={
              suggestionsOpen && activeId ? optionId(activeId) : undefined
            }
            value={content}
            maxLength={2000}
            disabled={sending}
            placeholder="Nhập tin nhắn..."
            onChange={(event) => {
              handleContentChange(event.target.value);
              setCaret(event.target.selectionStart ?? 0);
            }}
            onSelect={(event) =>
              setCaret(event.currentTarget.selectionStart ?? 0)
            }
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={(event) => {
              setComposing(false);
              setCaret(event.currentTarget.selectionStart ?? 0);
            }}
            onKeyDown={handleMentionKeyDown}
            style={{
              width: "100%",
              padding: 10,
              border: "1px solid var(--color-border)",
              borderRadius: 6,
              background: "var(--color-surface)",
              color: "var(--color-text)",
            }}
          />

          {suggestionsOpen && (
            <ul
              id={listId}
              role="listbox"
              aria-label="Gợi ý nhắc tên"
              style={{
                position: "absolute",
                bottom: "calc(100% + 6px)",
                left: 0,
                right: 0,
                maxHeight: 200,
                overflowY: "auto",
                zIndex: 10,
                margin: 0,
                padding: 4,
                listStyle: "none",
                background: "var(--color-surface)",
                border: "1px solid var(--color-border)",
                borderRadius: 8,
                boxShadow: "var(--shadow-md)",
              }}
            >
              {candidates.map((member) => (
                <li
                  key={member.userId}
                  id={optionId(member.userId)}
                  role="option"
                  aria-selected={member.userId === activeId}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    pickMember(member);
                  }}
                  style={{
                    padding: "8px 10px",
                    cursor: "pointer",
                    borderRadius: 6,
                    background:
                      member.userId === activeId
                        ? "var(--color-primary-soft)"
                        : "transparent",
                    color: "var(--color-text)",
                    fontSize: 13,
                  }}
                >
                  {member.user.name}
                </li>
              ))}
            </ul>
          )}
        </div>

        <button type="submit" disabled={sending || !content.trim()}>
          {sending ? "Đang gửi..." : "Gửi"}
        </button>
      </form>
    </section>
  );
}
