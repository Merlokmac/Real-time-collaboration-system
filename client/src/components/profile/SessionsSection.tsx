/*
 * Khu quản lý phiên đăng nhập trên ProfilePage (POST /auth/logout-all).
 * Thu hồi mọi phiên trên trình duyệt/thiết bị khác nhưng giữ nguyên phiên hiện tại; các thiết bị kia sẽ nhận
 * 401 ở request tiếp theo hoặc khi socket kết nối lại.
 */
import { useState } from 'react';
import { logoutAll } from '../../api/auth';
import { Button } from '../common/Button';
import { ConfirmDialog } from '../common/ConfirmDialog';
import styles from './SessionsSection.module.css';

export function SessionsSection() {
  const [confirming, setConfirming] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  async function handleConfirm() {
    const { revokedSessions } = await logoutAll();
    setConfirming(false);
    setStatusMessage(
      revokedSessions > 0
        ? `Đã đăng xuất ${revokedSessions} phiên trên các thiết bị khác.`
        : 'Không có phiên đăng nhập nào khác đang hoạt động.',
    );
  }

  return (
    <section className={styles.card} aria-labelledby="profile-sessions-heading">
      <div className={styles.header}>
        <h2 id="profile-sessions-heading">Phiên đăng nhập</h2>
        <p className={styles.description}>
          Thu hồi toàn bộ phiên đăng nhập trên các trình duyệt và thiết bị khác, giữ nguyên phiên hiện tại của bạn.
          Các thiết bị khác sẽ yêu cầu đăng nhập lại ở thao tác kế tiếp.
        </p>
      </div>

      {statusMessage && (
        <p className={styles.status} role="status">
          {statusMessage}
        </p>
      )}

      <div className={styles.actions}>
        <Button
          variant="secondary"
          onClick={() => {
            setStatusMessage(null);
            setConfirming(true);
          }}
        >
          Đăng xuất mọi thiết bị khác
        </Button>
      </div>

      {confirming && (
        <ConfirmDialog
          title="Đăng xuất mọi thiết bị khác?"
          confirmLabel="Đăng xuất thiết bị khác"
          danger
          onConfirm={handleConfirm}
          onCancel={() => setConfirming(false)}
        >
          Các trình duyệt và thiết bị khác đang dùng tài khoản này sẽ bị thu hồi phiên và phải đăng nhập lại ở lần
          tương tác kế tiếp. Phiên hiện tại của bạn vẫn được giữ nguyên.
        </ConfirmDialog>
      )}
    </section>
  );
}
