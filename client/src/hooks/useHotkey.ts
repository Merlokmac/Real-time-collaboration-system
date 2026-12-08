/*
 * Đăng ký một phím tắt toàn trang. Mọi phím tắt trong app đi qua hook này để quy tắc "khi nào KHÔNG được
 * kích hoạt" nằm ở một chỗ duy nhất:
 *   - đang gõ trong input, textarea, select, vùng contenteditable (trừ khi truyền allowInInput, ví dụ Ctrl+K);
 *   - bộ gõ tiếng Việt (Telex, VNI...) đang ghép chữ (isComposing hoặc keyCode 229): không có ngoại lệ;
 *   - đang có lớp phủ mở (Modal, menu thả xuống...) hoặc đang kéo thẻ;
 *   - sự kiện đã bị chỗ khác chặn (defaultPrevented).
 *
 * So khớp theo e.key. Phím như "?" cần Shift nhưng e.key đã là "?" rồi, nên Shift KHÔNG được so khi khai báo
 * phím; chỉ Ctrl, Alt, Meta phải khớp đúng với tùy chọn.
 */
import { useEffect, useRef } from 'react';
import { isBoardDragging, isOverlayOpen } from '../utils/overlayState';

export interface HotkeyOptions {
  /** Ctrl hoặc Cmd (⌘): dùng cho kiểu "Ctrl+K / ⌘K" */
  mod?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  meta?: boolean;
  /** Cho phép kích hoạt cả khi đang focus trong ô nhập (chỉ dành cho tổ hợp có Ctrl/⌘) */
  allowInInput?: boolean;
  /** Tắt tạm thời mà không phải bỏ đăng ký (ví dụ chưa đăng nhập) */
  enabled?: boolean;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** Phần tử đang được dnd-kit nhấc bằng bàn phím có aria-pressed="true" */
function isKeyboardDragging(): boolean {
  return document.activeElement?.getAttribute('aria-pressed') === 'true';
}

export function useHotkey(key: string, handler: (e: KeyboardEvent) => void, options: HotkeyOptions = {}) {
  // Giữ handler và options mới nhất trong ref để chỉ đăng ký listener một lần
  const handlerRef = useRef(handler);
  const optionsRef = useRef(options);
  useEffect(() => {
    handlerRef.current = handler;
    optionsRef.current = options;
  });

  const enabled = options.enabled ?? true;
  useEffect(() => {
    if (!enabled) return;
    const wanted = key.toLowerCase();

    function handleKeyDown(e: KeyboardEvent) {
      const opts = optionsRef.current;
      if (e.defaultPrevented) return;
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key.toLowerCase() !== wanted) return;

      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      if (opts.mod) {
        if (!ctrlOrMeta) return;
      } else {
        if (e.ctrlKey !== Boolean(opts.ctrl) || e.metaKey !== Boolean(opts.meta)) return;
      }
      if (e.altKey !== Boolean(opts.alt)) return;

      if (isTypingTarget(e.target) && !opts.allowInInput) return;
      if (isOverlayOpen() || isBoardDragging() || isKeyboardDragging()) return;

      handlerRef.current(e);
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [key, enabled]);
}
