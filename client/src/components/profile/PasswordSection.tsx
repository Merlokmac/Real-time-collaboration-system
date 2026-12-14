/*
 * Khu đổi mật khẩu độc lập trên ProfilePage (PATCH /auth/password).
 * - Giữ nguyên phiên hiện tại, thu hồi các phiên trên thiết bị khác.
 * - Map riêng `WRONG_PASSWORD` vào ô mật khẩu hiện tại, `SAME_PASSWORD` vào ô mật khẩu mới (cả hai không phải
 *   VALIDATION_ERROR nên getFieldErrors không tự bắt được).
 * - Lỗi 429 TOO_MANY_REQUESTS (dùng chung authLimiter với đăng nhập) hiện đầu form và giữ nguyên giá trị đang nhập.
 */
import { useState, type FormEvent } from 'react';
import { changePassword } from '../../api/auth';
import { ApiError, getErrorMessage, getFieldErrors } from '../../api/client';
import { LIMITS, validateChangePassword, type ChangePasswordErrors } from '../../utils/validation';
import { Button } from '../common/Button';
import { ErrorMessage } from '../common/ErrorMessage';
import { TextField } from '../common/TextField';
import styles from './PasswordSection.module.css';

type Field = keyof ChangePasswordErrors;

export function PasswordSection() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<ChangePasswordErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function clearFieldError(field: Field) {
    setErrors((prev) => ({ ...prev, [field]: undefined }));
    setFormError(null);
    setStatusMessage(null);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;

    setFormError(null);
    setStatusMessage(null);
    const clientErrors = validateChangePassword(currentPassword, newPassword, confirmPassword);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSubmitting(true);
    setErrors({});
    try {
      const { revokedSessions } = await changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setStatusMessage(
        revokedSessions > 0
          ? `Đã đổi mật khẩu và đăng xuất ${revokedSessions} phiên ở thiết bị khác.`
          : 'Đã đổi mật khẩu. Không có phiên đăng nhập nào khác cần đăng xuất.',
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === 'WRONG_PASSWORD') {
        setErrors({ currentPassword: err.message });
        return;
      }
      if (err instanceof ApiError && err.code === 'SAME_PASSWORD') {
        setErrors({ newPassword: err.message });
        return;
      }
      const fieldErrors = getFieldErrors(err);
      if (Object.keys(fieldErrors).length > 0) {
        setErrors(fieldErrors);
        return;
      }
      setFormError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="profile-password-heading">
      <div className={styles.header}>
        <h2 id="profile-password-heading">Đổi mật khẩu</h2>
        <p className={styles.description}>
          Đổi mật khẩu sẽ giữ nguyên phiên trên trình duyệt này và thu hồi các phiên đăng nhập ở thiết bị khác.
        </p>
      </div>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {formError && <ErrorMessage>{formError}</ErrorMessage>}
        {statusMessage && (
          <p className={styles.success} role="status">
            {statusMessage}
          </p>
        )}

        <TextField
          label="Mật khẩu hiện tại"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => {
            setCurrentPassword(e.target.value);
            clearFieldError('currentPassword');
          }}
          error={errors.currentPassword}
          maxLength={LIMITS.passwordMax}
        />

        <TextField
          label="Mật khẩu mới"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => {
            setNewPassword(e.target.value);
            clearFieldError('newPassword');
          }}
          error={errors.newPassword}
          hint={`Từ ${LIMITS.passwordMin} đến ${LIMITS.passwordMax} ký tự, khác mật khẩu hiện tại.`}
          maxLength={LIMITS.passwordMax}
        />

        <TextField
          label="Nhập lại mật khẩu mới"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            clearFieldError('confirmPassword');
          }}
          error={errors.confirmPassword}
          maxLength={LIMITS.passwordMax}
        />

        <div className={styles.actions}>
          <Button type="submit" loading={submitting}>
            {submitting ? 'Đang cập nhật…' : 'Đổi mật khẩu'}
          </Button>
        </div>
      </form>
    </section>
  );
}
