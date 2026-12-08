/*
 * Kiểm tra dữ liệu form phía client, giới hạn khớp với zod ở server/src/modules/{auth,users,projects,columns,tasks}/*.routes.ts.
 * Mục đích chỉ là báo lỗi sớm cho người dùng; server vẫn kiểm tra lại (không tin client).
 * Mỗi hàm trả về câu lỗi tiếng Việt, hoặc undefined nếu hợp lệ.
 */

export const LIMITS = {
  emailMax: 254,
  passwordMin: 8,
  passwordMax: 72, // bcrypt chỉ dùng 72 byte đầu nên server chặn ở 72
  nameMax: 60,
  avatarUrlMax: 500,
  projectNameMax: 100,
  projectDescriptionMax: 1000,
  columnNameMax: 50,
  taskTitleMax: 200,
  labelNameMax: 30,
  checklistItemMax: 200,
  checklistMaxItems: 50,
} as const;

// Đủ để bắt lỗi gõ nhầm thường gặp (thiếu @, thiếu tên miền); không cố khớp toàn bộ chuẩn RFC
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(value: string): string | undefined {
  const email = value.trim();
  if (!email) return 'Vui lòng nhập email';
  if (email.length > LIMITS.emailMax || !EMAIL_PATTERN.test(email)) return 'Email không hợp lệ';
  return undefined;
}

/** Mật khẩu khi đăng ký: 8–72 ký tự */
export function validateNewPassword(value: string): string | undefined {
  if (!value) return 'Vui lòng nhập mật khẩu';
  if (value.length < LIMITS.passwordMin) return `Mật khẩu tối thiểu ${LIMITS.passwordMin} ký tự`;
  if (value.length > LIMITS.passwordMax) return `Mật khẩu tối đa ${LIMITS.passwordMax} ký tự`;
  return undefined;
}

/** Mật khẩu khi đăng nhập: chỉ cần không trống (không gợi ý luật mật khẩu cho người đoán mò) */
export function validateLoginPassword(value: string): string | undefined {
  if (!value) return 'Vui lòng nhập mật khẩu';
  return undefined;
}

export function validateConfirmPassword(password: string, confirm: string): string | undefined {
  if (!confirm) return 'Vui lòng nhập lại mật khẩu';
  if (password !== confirm) return 'Mật khẩu nhập lại không khớp';
  return undefined;
}

export function validateName(value: string): string | undefined {
  const name = value.trim();
  if (!name) return 'Tên không được để trống';
  if (name.length > LIMITS.nameMax) return `Tên tối đa ${LIMITS.nameMax} ký tự`;
  return undefined;
}

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
/** Chỉ khớp đường dẫn ảnh đại diện do chính backend sinh ra; chặn `..`, `?`, `#`, khoảng trắng và `//`. */
const LOCAL_AVATAR_PATTERN = /^\/api\/uploads\/avatars\/[A-Za-z0-9._-]+$/;
const AVATAR_ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

/** Đúng đường dẫn ảnh đại diện nội bộ do `POST /users/me/avatar` sinh ra. */
export function isUploadedAvatarUrl(value: string | null | undefined): boolean {
  return Boolean(value && LOCAL_AVATAR_PATTERN.test(value) && !value.includes('..'));
}

/**
 * Kiểm tra nguồn ảnh đại diện nói chung (để hiển thị / xem trước an toàn):
 * chấp nhận rỗng, `/api/uploads/avatars/<tên-file-an-toàn>`, hoặc URL `http://` / `https://`.
 * Chặn `//evil.com/...`, `..`, `javascript:`, `data:`.
 */
export function validateAvatarUrl(value: string): string | undefined {
  const url = value.trim();
  if (!url) return undefined;
  if (url.length > LIMITS.avatarUrlMax) return `Đường dẫn tối đa ${LIMITS.avatarUrlMax} ký tự`;
  if (url.startsWith('/')) {
    return isUploadedAvatarUrl(url) ? undefined : 'Đường dẫn ảnh không hợp lệ';
  }
  try {
    const { protocol } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return 'Đường dẫn phải bắt đầu bằng http:// hoặc https://';
  } catch {
    return 'Đường dẫn ảnh không hợp lệ';
  }
  return undefined;
}

/**
 * Kiểm tra ô nhập đường dẫn ảnh ngoài gửi lên `PATCH /users/me`.
 * Khác `validateAvatarUrl`: `PATCH /users/me` ở server dùng `z.string().url()` nên từ chối `/api/uploads/avatars/...`,
 * do đó ô này chỉ nhận rỗng hoặc URL tuyệt đối `http://` / `https://`.
 */
export function validateExternalAvatarUrl(value: string): string | undefined {
  const url = value.trim();
  if (!url) return undefined;
  if (url.length > LIMITS.avatarUrlMax) return `Đường dẫn tối đa ${LIMITS.avatarUrlMax} ký tự`;
  try {
    const { protocol } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return 'Đường dẫn phải bắt đầu bằng http:// hoặc https://';
  } catch {
    return 'Đường dẫn phải bắt đầu bằng http:// hoặc https://';
  }
  return undefined;
}

/** Kiểm tra file ảnh đại diện trước khi upload (`POST /users/me/avatar`). */
export function validateAvatarFile(file: Pick<File, 'size' | 'type'>): string | undefined {
  if (file.size === 0) return 'Tệp ảnh rỗng, vui lòng chọn ảnh khác';
  if (file.size > AVATAR_MAX_BYTES) return 'Ảnh đại diện tối đa 2MB';
  // Trên Windows đôi khi `file.type` rỗng dù là ảnh thật → chỉ chặn khi có MIME mà không thuộc 4 loại cho phép;
  // server luôn kiểm magic bytes lại.
  if (file.type !== '' && !AVATAR_ALLOWED_TYPES.has(file.type)) {
    return 'Chỉ hỗ trợ ảnh PNG, JPG, GIF hoặc WEBP';
  }
  return undefined;
}

export interface ChangePasswordErrors {
  currentPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
}

/** Kiểm tra form đổi mật khẩu (`PATCH /auth/password`), chặn sớm lỗi trùng/quá dài để không tốn bộ đếm 429. */
export function validateChangePassword(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string,
): ChangePasswordErrors {
  const currentError = !currentPassword
    ? 'Vui lòng nhập mật khẩu hiện tại'
    : currentPassword.length > LIMITS.passwordMax
      ? `Mật khẩu tối đa ${LIMITS.passwordMax} ký tự`
      : undefined;

  let nextError = validateNewPassword(newPassword);
  if (!nextError && currentPassword && newPassword === currentPassword) {
    nextError = 'Mật khẩu mới phải khác mật khẩu hiện tại';
  }

  const confirmError = validateConfirmPassword(newPassword, confirmPassword);
  return compactErrors({
    currentPassword: currentError,
    newPassword: nextError,
    confirmPassword: confirmError,
  });
}

export function validateProjectName(value: string): string | undefined {
  const name = value.trim();
  if (!name) return 'Tên dự án không được để trống';
  if (name.length > LIMITS.projectNameMax) return `Tên dự án tối đa ${LIMITS.projectNameMax} ký tự`;
  return undefined;
}

export function validateProjectDescription(value: string): string | undefined {
  if (value.trim().length > LIMITS.projectDescriptionMax) return `Mô tả tối đa ${LIMITS.projectDescriptionMax} ký tự`;
  return undefined;
}

export function validateColumnName(value: string): string | undefined {
  const name = value.trim();
  if (!name) return 'Tên cột không được để trống';
  if (name.length > LIMITS.columnNameMax) return `Tên cột tối đa ${LIMITS.columnNameMax} ký tự`;
  return undefined;
}

export function validateTaskTitle(value: string): string | undefined {
  const title = value.trim();
  if (!title) return 'Tiêu đề không được để trống';
  if (title.length > LIMITS.taskTitleMax) return `Tiêu đề tối đa ${LIMITS.taskTitleMax} ký tự`;
  return undefined;
}

export function validateLabelName(value: string): string | undefined {
  const name = value.trim();
  if (!name) return 'Tên nhãn không được để trống';
  if (name.length > LIMITS.labelNameMax) return `Tên nhãn tối đa ${LIMITS.labelNameMax} ký tự`;
  return undefined;
}

export function validateChecklistContent(value: string): string | undefined {
  const content = value.trim();
  if (!content) return 'Nội dung mục không được để trống';
  if (content.length > LIMITS.checklistItemMax) return `Nội dung tối đa ${LIMITS.checklistItemMax} ký tự`;
  return undefined;
}

/** Bỏ các trường không có lỗi; dùng `Object.keys(errors).length === 0` để biết form hợp lệ */
export function compactErrors<K extends string>(errors: Record<K, string | undefined>): Partial<Record<K, string>> {
  const result: Partial<Record<K, string>> = {};
  for (const key of Object.keys(errors) as K[]) {
    if (errors[key]) result[key] = errors[key];
  }
  return result;
}
