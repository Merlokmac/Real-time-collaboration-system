/*
 * Menu thả xuống gắn với một nút (ví dụ nút ⋯ của cột).
 *
 * Menu được render qua portal với position: fixed, tính theo vị trí nút lúc mở. Lý do: cột nằm trong
 * vùng bảng có overflow (cuộn ngang/dọc), nếu đặt menu absolute bên trong thì sẽ bị cắt mất ở cột ngắn.
 * Vì vị trí chỉ tính lúc mở, cuộn trang hoặc đổi kích thước cửa sổ thì đóng menu cho đơn giản.
 *
 * Đóng khi: chọn một mục, bấm ra ngoài, Esc (trả focus về nút), cuộn, đổi kích thước.
 */
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { registerOverlay } from '../../utils/overlayState';
import styles from './DropdownMenu.module.css';

export interface DropdownMenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
}

interface DropdownMenuProps {
  /** Nội dung nút mở menu (thường là "⋯") */
  trigger: ReactNode;
  /** Tên của nút cho trình đọc màn hình, ví dụ "Tùy chọn cột Việc cần làm" */
  label: string;
  items: DropdownMenuItem[];
  className?: string;
  /** Khóa nút (ví dụ thẻ đang chờ server lưu) */
  disabled?: boolean;
}

export function DropdownMenu({ trigger, label, items, className, disabled }: DropdownMenuProps) {
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const open = position !== null;

  function toggle() {
    if (open) {
      setPosition(null);
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    // Menu rộng tối thiểu 200px + 8px lề: nếu nút sát mép trái (rect.right < 208) thì neo trái để không bị cắt khỏi viewport
    const top = rect.bottom + 4;
    if (rect.right < 208) {
      setPosition({ top, left: Math.max(8, rect.left) });
    } else {
      setPosition({ top, right: Math.max(8, window.innerWidth - rect.right) });
    }
  }

  useEffect(() => {
    if (!open) return;
    // Báo cho phím tắt toàn trang (useHotkey) biết đang có menu mở
    const unregisterOverlay = registerOverlay();
    // Focus mục đầu tiên để dùng được bằng bàn phím
    menuRef.current?.querySelector('button')?.focus();

    const close = () => setPosition(null);
    function handlePointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      close();
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
      buttonRef.current?.focus();
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    // capture: true để bắt cả cuộn bên trong vùng bảng (sự kiện scroll không nổi bọt)
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      unregisterOverlay();
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={[styles.trigger, className].filter(Boolean).join(' ')}
        onClick={toggle}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
          <div ref={menuRef} id={menuId} className={styles.menu} style={position} role="menu">
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={`${styles.item} ${item.danger ? styles.danger : ''}`}
                onClick={() => {
                  setPosition(null);
                  // Trả focus về nút trigger TRƯỚC onSelect để Modal (lưu document.activeElement lúc mount) trả focus đúng khi đóng
                  buttonRef.current?.focus();
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
