/*
 * Trang hồ sơ:
 *   1. Thẻ Thông tin cá nhân: ảnh đại diện (tải từ máy / xóa ảnh / hoặc nhập URL ngoài http/https) và tên hiển thị.
 *      - `PATCH /users/me` ở server dùng `z.string().url()` nên từ chối đường dẫn nội bộ `/api/uploads/avatars/...`.
 *        Vì vậy ô URL chỉ giữ URL ngoài (`http://` / `https://`) và kiểm bằng `validateExternalAvatarUrl`; khi đang
 *        dùng ảnh upload từ máy thì ô này để trống và KHÔNG gửi lại `avatarUrl` khi chỉ đổi tên.
 *      - Ngay sau khi upload/xóa ảnh thành công, ô URL ngoài được reset về rỗng để link cũ không vô tình ghi đè ở
 *        lần Lưu tên kế tiếp. Khóa chéo `avatarAction` ↔ `profileSaving` để tránh response cũ ghi đè nhau trong context.
 *   2. Thẻ Đổi mật khẩu (`PasswordSection`).
 *   3. Thẻ Phiên đăng nhập (`SessionsSection`).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getErrorMessage, getFieldErrors } from '../api/client';
import type { UpdateMeInput } from '../api/auth';
import { Avatar } from '../components/common/Avatar';
import { Button } from '../components/common/Button';
import { ErrorMessage } from '../components/common/ErrorMessage';
import { TextField } from '../components/common/TextField';
import { PageContainer } from '../components/layout/AppLayout';
import { AvatarSection, type AvatarAction } from '../components/profile/AvatarSection';
import { PasswordSection } from '../components/profile/PasswordSection';
import { SessionsSection } from '../components/profile/SessionsSection';
import { useAuth } from '../hooks/useAuth';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import {
  compactErrors,
  isUploadedAvatarUrl,
  LIMITS,
  validateAvatarFile,
  validateExternalAvatarUrl,
  validateName,
} from '../utils/validation';
import styles from './ProfilePage.module.css';

type Field = 'name' | 'avatarUrl';
type Errors = Partial<Record<Field, string>>;

function extractExternalAvatarUrl(url: string | null | undefined): string {
  return url && !isUploadedAvatarUrl(url) ? url : '';
}

export function ProfilePage() {
  useDocumentTitle('Hồ sơ');
  const { user, updateMe, uploadAvatar, deleteAvatar } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [avatarUrlInput, setAvatarUrlInput] = useState(() => extractExternalAvatarUrl(user?.avatarUrl));
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);

  const [avatarAction, setAvatarAction] = useState<AvatarAction>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarStatus, setAvatarStatus] = useState<string | null>(null);
  const [uploadingPreviewUrl, setUploadingPreviewUrl] = useState<string | null>(null);
  const previewBlobRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewBlobRef.current) {
        URL.revokeObjectURL(previewBlobRef.current);
        previewBlobRef.current = null;
      }
    };
  }, []);

  if (!user) return null;

  const trimmedName = name.trim();
  const trimmedExternalUrl = avatarUrlInput.trim();
  const currentExternalUrl = extractExternalAvatarUrl(user.avatarUrl);
  const changes: UpdateMeInput = {};
  if (trimmedName !== user.name) changes.name = trimmedName;
  if (trimmedExternalUrl !== currentExternalUrl) {
    changes.avatarUrl = trimmedExternalUrl || null;
  }
  const dirty = Object.keys(changes).length > 0;

  // Xem trước 3 tầng: ảnh đang upload > URL ngoài hợp lệ đang nhập > ảnh đã upload trên server > chữ cái đầu
  const previewSrc =
    uploadingPreviewUrl ??
    (trimmedExternalUrl !== ''
      ? !validateExternalAvatarUrl(trimmedExternalUrl)
        ? trimmedExternalUrl
        : null
      : isUploadedAvatarUrl(user.avatarUrl)
        ? user.avatarUrl
        : null);

  function clearFieldError(field: Field) {
    setErrors((prev) => ({ ...prev, [field]: undefined }));
    setFormError(null);
    setSaved(false);
  }

  async function handleAvatarUpload(file: File) {
    if (profileSaving || avatarAction !== null) return;
    const fileError = validateAvatarFile(file);
    if (fileError) {
      setAvatarError(fileError);
      setAvatarStatus(null);
      return;
    }

    const blobUrl = URL.createObjectURL(file);
    if (previewBlobRef.current) URL.revokeObjectURL(previewBlobRef.current);
    previewBlobRef.current = blobUrl;

    setAvatarAction('uploading');
    setAvatarError(null);
    setAvatarStatus(null);
    setUploadingPreviewUrl(blobUrl);
    try {
      await uploadAvatar(file);
      // Xóa URL ngoài cũ khỏi ô input để lần Lưu tên tiếp theo không vô tình gửi đè lên ảnh mới upload
      setAvatarUrlInput('');
      setErrors((prev) => ({ ...prev, avatarUrl: undefined }));
      setFormError(null);
      setSaved(false);
      setAvatarStatus('Đã cập nhật ảnh đại diện.');
    } catch (err) {
      setAvatarError(getErrorMessage(err));
    } finally {
      if (previewBlobRef.current === blobUrl) {
        URL.revokeObjectURL(blobUrl);
        previewBlobRef.current = null;
      }
      setUploadingPreviewUrl(null);
      setAvatarAction(null);
    }
  }

  async function handleAvatarDelete() {
    if (profileSaving || avatarAction !== null || !user?.avatarUrl) return;
    setAvatarAction('deleting');
    setAvatarError(null);
    setAvatarStatus(null);
    try {
      await deleteAvatar();
      setAvatarUrlInput('');
      setErrors((prev) => ({ ...prev, avatarUrl: undefined }));
      setFormError(null);
      setSaved(false);
      setAvatarStatus('Đã xóa ảnh đại diện.');
    } catch (err) {
      setAvatarError(getErrorMessage(err));
    } finally {
      setAvatarAction(null);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (profileSaving || avatarAction !== null || !dirty) return;

    const clientErrors = compactErrors({
      name: validateName(name),
      avatarUrl: validateExternalAvatarUrl(avatarUrlInput),
    });
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setProfileSaving(true);
    setFormError(null);
    try {
      const updated = await updateMe(changes);
      setName(updated.name);
      setAvatarUrlInput(extractExternalAvatarUrl(updated.avatarUrl));
      setAvatarError(null);
      setAvatarStatus(null);
      setSaved(true);
    } catch (err) {
      const fieldErrors = getFieldErrors(err);
      setErrors(fieldErrors);
      if (Object.keys(fieldErrors).length === 0) setFormError(getErrorMessage(err));
    } finally {
      setProfileSaving(false);
    }
  }

  function handleReset() {
    if (profileSaving || avatarAction !== null) return;
    setName(user!.name);
    setAvatarUrlInput(extractExternalAvatarUrl(user!.avatarUrl));
    setErrors({});
    setFormError(null);
    setSaved(false);
  }

  const avatarBusy = avatarAction !== null;

  return (
    <PageContainer>
      <div className={styles.page}>
        <h1>Hồ sơ</h1>

        <section className={styles.card} aria-labelledby="profile-info-heading">
          <h2 id="profile-info-heading" className="visually-hidden">
            Thông tin cá nhân
          </h2>

          <div className={styles.identity}>
            <Avatar name={trimmedName || user.name} id={user.id} src={previewSrc} size="lg" />
            <div className={styles.identityText}>
              <strong>{trimmedName || user.name}</strong>
              <span>{user.email}</span>
            </div>
          </div>

          <AvatarSection
            hasAvatar={user.avatarUrl !== null}
            disabled={profileSaving}
            action={avatarAction}
            error={avatarError}
            statusMessage={avatarStatus}
            onUpload={handleAvatarUpload}
            onDelete={handleAvatarDelete}
          />

          <form className={styles.form} onSubmit={handleSubmit} noValidate>
            {formError && <ErrorMessage>{formError}</ErrorMessage>}
            {saved && (
              <p className={styles.success} role="status">
                Đã lưu thay đổi.
              </p>
            )}

            <TextField
              label="Tên hiển thị"
              name="name"
              autoComplete="name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                clearFieldError('name');
              }}
              error={errors.name}
              maxLength={LIMITS.nameMax}
            />
            <TextField
              label="Đường dẫn ảnh ngoài (tùy chọn)"
              name="avatarUrl"
              type="url"
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="https://…"
              value={avatarUrlInput}
              onChange={(e) => {
                setAvatarUrlInput(e.target.value);
                clearFieldError('avatarUrl');
              }}
              error={errors.avatarUrl}
              hint={
                isUploadedAvatarUrl(user.avatarUrl)
                  ? 'Đang dùng ảnh đã tải lên. Nhập link http(s) mới nếu muốn thay bằng ảnh ngoài.'
                  : 'Nhập link http(s) tới ảnh, hoặc để trống để dùng chữ cái đầu của tên.'
              }
              maxLength={LIMITS.avatarUrlMax}
            />
            <TextField label="Email" name="email" value={user.email} disabled hint="Không thể đổi email." />

            <div className={styles.actions}>
              <Button variant="secondary" onClick={handleReset} disabled={!dirty || profileSaving || avatarBusy}>
                Hoàn tác
              </Button>
              <Button type="submit" loading={profileSaving} disabled={!dirty || avatarBusy}>
                {profileSaving ? 'Đang lưu…' : 'Lưu thay đổi'}
              </Button>
            </div>
          </form>
        </section>

        <PasswordSection />
        <SessionsSection />
      </div>
    </PageContainer>
  );
}
