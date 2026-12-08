/*
 * Ô soạn bình luận mới trong chi tiết thẻ.
 *
 * Không nằm trong <form> của bản nháp thẻ (TaskDetail): Enter ở đây chỉ gửi bình luận, không lưu thẻ.
 *
 * - Enter gửi; Shift+Enter xuống dòng. Enter lúc bộ gõ đang ghép chữ (isComposing / keyCode 229) là chốt chữ, không gửi.
 * - Gửi xong thì xóa ô. Nội dung được xóa NGAY khi bấm (bình luận hiện ngay ở danh sách dạng "Đang gửi…"),
 *   và chỉ khôi phục nếu server từ chối vì không hợp lệ (400). Nếu lỗi mạng, bản tạm ở danh sách có nút "Gửi lại".
 * - Chặn gửi đúp bằng ref (`sendingRef`): ô đã trống sau lần gửi đầu, nhưng Enter nhanh có thể đến trước khi React
 *   cập nhật state.
 * - Esc: chỉ `stopPropagation()` để Modal không đóng cả hộp thoại, và KHÔNG xóa chữ đang gõ.
 * - Gợi ý @tên (mẫu ARIA combobox + listbox): gõ "@" rồi chữ thì hiện tối đa 6 thành viên, lọc không dấu theo tên. Khi danh sách
 *   MỞ: ↑/↓ chọn (quay vòng), Enter/Tab chèn "@Tên " (Enter KHÔNG gửi), Esc chỉ đóng danh sách (stopPropagation để Modal không
 *   đóng). Khi đóng, mọi phím chạy như cũ. Đang ghép chữ (IME/Telex) thì không gợi ý và không bắt các phím này.
 *   Nội dung vẫn là chữ thuần "@Tên" trong `content` (server chỉ nhận `content`), cách gửi/clientId/gửi lại không đổi.
 *   Bấm chuột chọn dùng onMouseDown preventDefault để ô không mất focus; mất focus hoặc con trỏ rời đoạn @ thì đóng.
 * - `onDirtyChange(true)` khi ô có chữ chưa gửi (không tính khoảng trắng): chi tiết thẻ dựa vào đó để hỏi lại trước khi đóng.
 * - id của ô nhập/thông báo lỗi sinh bằng useId() (không cứng) để không trùng khi có nhiều ô soạn trên trang.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { getErrorMessage } from '../../api/client';
import type { ProjectMember } from '../../types';
import { findMentionQuery, insertMention } from '../../utils/mentions';
import { normalizeSearch, filterByQuery } from '../../utils/searchText';
import { Avatar } from '../common/Avatar';
import { Button } from '../common/Button';
import { ErrorMessage } from '../common/ErrorMessage';
import styles from './CommentComposer.module.css';

/** Giới hạn khớp server (1–2000 ký tự sau khi cắt khoảng trắng hai đầu). */
const COMMENT_MAX_LENGTH = 2000;
/** Hiện bộ đếm ký tự khi gần đầy */
const COUNTER_THRESHOLD = 1800;
/** Số gợi ý @tên tối đa */
const MAX_SUGGESTIONS = 6;

/**
 * Thành viên khớp "@query". Một từ: lọc không dấu theo từng từ (như Ctrl+K). Có khoảng trắng (đang gõ tên nhiều chữ):
 * tên phải BẮT ĐẦU bằng chuỗi đã gõ (kể cả khoảng trắng cuối), nên sau khi chèn trọn "@Huân " danh sách tự đóng.
 */
function findCandidates(members: ProjectMember[], query: string): ProjectMember[] {
  const matched = /\s/.test(query)
    ? members.filter((m) =>
        normalizeSearch(m.user.name).startsWith(normalizeSearch(query) + (/\s$/.test(query) ? ' ' : '')),
      )
    : filterByQuery(members, (m) => m.user.name, query);
  return matched.slice(0, MAX_SUGGESTIONS);
}

interface CommentComposerProps {
  /** Thành viên dự án để gợi ý @tên; null = chưa tải (không gợi ý) */
  members: ProjectMember[] | null;
  /** Gửi nội dung đã cắt khoảng trắng. Lỗi 400 ném ra để hiện dưới ô; lỗi khác đã được xử lý ở bản tạm. */
  onSend: (content: string) => Promise<void>;
  /** Ô soạn có chữ chưa gửi hay không (đổi mỗi khi người dùng gõ/xóa/gửi) */
  onDirtyChange?: (dirty: boolean) => void;
}

export function CommentComposer({ members, onSend, onDirtyChange }: CommentComposerProps) {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const listId = `${inputId}-mentions`;
  const optionId = (userId: string) => `${inputId}-opt-${userId}`;

  // ---------- Gợi ý @tên ----------
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [composing, setComposing] = useState(false);
  // Đã chọn xong / bấm Esc ở đoạn @ này: không mở lại cho tới khi "@từ-khóa" đổi
  const [dismissed, setDismissed] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState<{ key: string; userId: string } | null>(null);
  const pendingCaretRef = useRef<number | null>(null);

  const mention = members && focused && !composing ? findMentionQuery(text, caret) : null;
  const isDismissed = mention !== null && dismissed?.start === mention.start && dismissed.query === mention.query;
  const candidates = mention && members && !isDismissed ? findCandidates(members, mention.query) : [];
  const open = candidates.length > 0;
  // Mục đang chọn lưu theo userId; chỉ về mục đầu khi từ khóa (đã chuẩn hóa) thật sự đổi
  const queryKey = mention ? normalizeSearch(mention.query) : '';
  const activeId =
    active && active.key === queryKey && candidates.some((m) => m.userId === active.userId)
      ? active.userId
      : candidates[0]?.userId;

  useEffect(() => {
    if (open && activeId) document.getElementById(optionId(activeId))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- optionId chỉ phụ thuộc inputId
  }, [open, activeId]);

  // Đặt con trỏ sau khi React ghi văn bản mới vào ô (chèn tên xong)
  useLayoutEffect(() => {
    if (pendingCaretRef.current !== null && textareaRef.current) {
      textareaRef.current.setSelectionRange(pendingCaretRef.current, pendingCaretRef.current);
      pendingCaretRef.current = null;
    }
  }, [text]);

  function pickMember(member: ProjectMember) {
    if (!mention) return;
    const next = insertMention(text, mention.start, caret, member.user.name);
    if (next.text.length > COMMENT_MAX_LENGTH) return;
    pendingCaretRef.current = next.caret;
    setText(next.text);
    setCaret(next.caret);
    setDismissed({ start: mention.start, query: `${member.user.name} ` });
  }

  const trimmed = text.trim();
  const canSend = trimmed.length > 0;

  // Báo lên cha qua ref: cha có thể truyền hàm mới ở mỗi lần render, không muốn effect chạy lại vì thế
  const onDirtyChangeRef = useRef(onDirtyChange);
  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  });
  useEffect(() => {
    onDirtyChangeRef.current?.(canSend);
  }, [canSend]);

  async function submit() {
    if (sendingRef.current || !canSend) return;
    sendingRef.current = true;
    const sent = trimmed;
    setError(null);
    setText('');
    try {
      await onSend(sent);
    } catch (err) {
      // Không gửi được và gửi lại cũng vô ích (400 không hợp lệ, 403, 404 thẻ đã bị xóa): đưa chữ lại vào ô để người
      // dùng sửa hoặc chép đi, kèm thông báo. Chỉ khi người dùng chưa gõ gì mới (không ghi đè chữ mới gõ)
      setText((current) => (current === '' ? sent : current));
      setError(getErrorMessage(err));
    } finally {
      sendingRef.current = false;
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const imeBusy = e.nativeEvent.isComposing || e.keyCode === 229;
    if (open && !imeBusy && mention) {
      const index = Math.max(
        0,
        candidates.findIndex((m) => m.userId === activeId),
      );
      const select = (i: number) =>
        setActive({ key: queryKey, userId: candidates[(i + candidates.length) % candidates.length].userId });
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        select(index + 1);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        select(index - 1);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pickMember(candidates[index]);
        return;
      }
      if (e.key === 'Escape') {
        // Chỉ đóng danh sách; Modal lắng nghe Esc ở document nên phải chặn nổi bọt, nếu không hộp thẻ đóng theo
        e.stopPropagation();
        setDismissed({ start: mention.start, query: mention.query });
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      void submit();
    } else if (e.key === 'Escape') {
      // Chỉ chặn để Modal không đóng; chữ đang gõ giữ nguyên
      e.stopPropagation();
    }
  }

  const remaining = COMMENT_MAX_LENGTH - text.length;

  return (
    <div className={styles.composer}>
      <label className={styles.srOnly} htmlFor={inputId}>
        Viết bình luận
      </label>
      <div className={styles.field}>
        <textarea
          ref={textareaRef}
          id={inputId}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open && activeId ? optionId(activeId) : undefined}
          className={styles.input}
          rows={2}
          maxLength={COMMENT_MAX_LENGTH}
          placeholder="Viết bình luận…"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            setError(null);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={(e) => {
            setComposing(false);
            setCaret(e.currentTarget.selectionStart);
          }}
          onKeyDown={handleKeyDown}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
        />
        {open && (
          <ul id={listId} role="listbox" aria-label="Gợi ý nhắc tên" className={styles.suggestions}>
            {candidates.map((m) => (
              <li
                key={m.userId}
                id={optionId(m.userId)}
                role="option"
                aria-selected={m.userId === activeId}
                className={m.userId === activeId ? `${styles.option} ${styles.optionActive}` : styles.option}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pickMember(m);
                }}
              >
                <Avatar name={m.user.name} id={m.userId} src={m.user.avatarUrl} size="sm" />
                <span className={styles.optionName}>{m.user.name}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <span className={styles.srOnly} aria-live="polite">
        {open ? `${candidates.length} gợi ý, dùng phím lên xuống để chọn` : ''}
      </span>
      <div className={styles.actions}>
        {text.length > COUNTER_THRESHOLD && (
          <span className={styles.counter} aria-live="polite">
            Còn {remaining} ký tự
          </span>
        )}
        <Button onClick={() => void submit()} disabled={!canSend}>
          Gửi
        </Button>
      </div>
      {error && (
        <div id={errorId}>
          <ErrorMessage>{error}</ErrorMessage>
        </div>
      )}
    </div>
  );
}
