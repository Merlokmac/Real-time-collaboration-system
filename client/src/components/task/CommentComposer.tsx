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
 * - `onDirtyChange(true)` khi ô có chữ chưa gửi (không tính khoảng trắng): chi tiết thẻ dựa vào đó để hỏi lại trước khi đóng.
 * - id của ô nhập/thông báo lỗi sinh bằng useId() (không cứng) để không trùng khi có nhiều ô soạn trên trang.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { getErrorMessage } from '../../api/client';
import { Button } from '../common/Button';
import { ErrorMessage } from '../common/ErrorMessage';
import styles from './CommentComposer.module.css';

/** Giới hạn khớp server (1–2000 ký tự sau khi cắt khoảng trắng hai đầu). */
const COMMENT_MAX_LENGTH = 2000;
/** Hiện bộ đếm ký tự khi gần đầy */
const COUNTER_THRESHOLD = 1800;

interface CommentComposerProps {
  /** Gửi nội dung đã cắt khoảng trắng. Lỗi 400 ném ra để hiện dưới ô; lỗi khác đã được xử lý ở bản tạm. */
  onSend: (content: string) => Promise<void>;
  /** Ô soạn có chữ chưa gửi hay không (đổi mỗi khi người dùng gõ/xóa/gửi) */
  onDirtyChange?: (dirty: boolean) => void;
}

export function CommentComposer({ onSend, onDirtyChange }: CommentComposerProps) {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const sendingRef = useRef(false);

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
      <textarea
        id={inputId}
        className={styles.input}
        rows={2}
        maxLength={COMMENT_MAX_LENGTH}
        placeholder="Viết bình luận…"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        onKeyDown={handleKeyDown}
        aria-invalid={error !== null}
        aria-describedby={error ? errorId : undefined}
      />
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
