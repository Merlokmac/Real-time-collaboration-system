/*
 * Thông báo nổi ở đáy trang cho sửa nhanh trên thẻ (xem hooks/useQuickEdit.ts).
 * Với xung đột 409: hiện giá trị người dùng vừa nhập, nút "Chép" (clipboard) và nút "Mở thẻ" để xem bản mới.
 */
import { useState } from 'react';
import type { QuickEditToast as ToastData } from '../../hooks/useQuickEdit';
import styles from './QuickEditToast.module.css';

interface QuickEditToastProps {
  toast: ToastData | null;
  onOpenTask: (taskId: string) => void;
  onDismiss: () => void;
}

export function QuickEditToast({ toast, onOpenTask, onDismiss }: QuickEditToastProps) {
  // Chép xong báo "Đã chép" (true) hoặc "Không chép được" (false); null = chưa bấm
  const [copyResult, setCopyResult] = useState<boolean | null>(null);
  if (!toast) return null;

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyResult(true);
    } catch {
      // Clipboard API bị chặn (trang không an toàn, tài liệu chưa có focus...): thử cách cũ qua ô nhập tạm.
      // Vẫn không được thì báo để người dùng tự bôi đen chữ trong thông báo.
      setCopyResult(copyByTextarea(text));
    }
  }

  return (
    <div className={styles.toast} role="alert">
      <div className={styles.body}>
        <span>{toast.message}</span>
        {toast.kind === 'conflict' && (
          <>
            <span className={styles.value}>
              {toast.label}: <strong>{toast.value}</strong>
            </span>
            <div className={styles.actions}>
              <button type="button" className={styles.action} onClick={() => void copy(toast.value)}>
                Chép
              </button>
              <button
                type="button"
                className={styles.action}
                onClick={() => {
                  onOpenTask(toast.taskId);
                  onDismiss();
                }}
              >
                Mở thẻ
              </button>
              {copyResult !== null && <span role="status">{copyResult ? 'Đã chép' : 'Không chép được, hãy bôi đen chữ ở trên'}</span>}
            </div>
          </>
        )}
      </div>
      <button type="button" className={styles.close} onClick={onDismiss} aria-label="Đóng thông báo">
        ×
      </button>
    </div>
  );
}

/** Cách chép dự phòng: đặt chữ vào một ô nhập ẩn rồi gọi execCommand('copy'). */
function copyByTextarea(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
