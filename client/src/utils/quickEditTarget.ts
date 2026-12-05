// Nhận ra sự kiện đến từ vùng sửa nhanh trên thẻ (xem components/board/TaskQuickEdit.tsx)

/** Sự kiện đến từ vùng sửa nhanh hay menu của nó: thẻ không được coi đó là kéo / mở thẻ. */
export function isQuickEditTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-quick-edit], [role="menu"]') !== null;
}
