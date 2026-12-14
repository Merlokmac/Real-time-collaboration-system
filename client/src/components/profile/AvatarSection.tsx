/*
 * Khu thao tác ảnh đại diện trên ProfilePage: tải ảnh từ máy (POST /users/me/avatar) và xóa ảnh hiện tại
 * (DELETE /users/me/avatar). State bận/khóa chéo do ProfilePage giữ để không chạy song song với PATCH /users/me.
 */
import { useRef, type ChangeEvent } from 'react';
import { Button } from '../common/Button';
import { ErrorMessage } from '../common/ErrorMessage';
import styles from './AvatarSection.module.css';

export type AvatarAction = 'uploading' | 'deleting' | null;

interface AvatarSectionProps {
  /** Người dùng hiện có ảnh đại diện (từ máy hoặc URL ngoài) để hiện nút Xóa ảnh */
  hasAvatar: boolean;
  /** Khóa chéo khi form thông tin cá nhân đang gửi */
  disabled: boolean;
  action: AvatarAction;
  error: string | null;
  statusMessage: string | null;
  onUpload: (file: File) => void;
  onDelete: () => void;
}

export function AvatarSection({
  hasAvatar,
  disabled,
  action,
  error,
  statusMessage,
  onUpload,
  onDelete,
}: AvatarSectionProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = disabled || action !== null;

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset value ngay để chọn lại đúng file đó (sau khi sửa hoặc thử lại) vẫn kích hoạt onChange
    e.target.value = '';
    if (!file || busy) return;
    onUpload(file);
  }

  return (
    <div className={styles.section}>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className={styles.fileInput}
        onChange={handleFileChange}
        tabIndex={-1}
        aria-hidden="true"
      />

      <div className={styles.controls}>
        <Button
          variant="secondary"
          loading={action === 'uploading'}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {action === 'uploading' ? 'Đang tải ảnh…' : 'Tải ảnh lên'}
        </Button>

        {hasAvatar && (
          <Button variant="ghost" loading={action === 'deleting'} disabled={busy} onClick={onDelete}>
            {action === 'deleting' ? 'Đang xóa…' : 'Xóa ảnh'}
          </Button>
        )}
      </div>

      <p className={styles.hint}>Hỗ trợ ảnh PNG, JPG, GIF hoặc WEBP, tối đa 2MB.</p>

      {error && <ErrorMessage>{error}</ErrorMessage>}
      {statusMessage && (
        <p className={styles.status} role="status">
          {statusMessage}
        </p>
      )}
    </div>
  );
}
