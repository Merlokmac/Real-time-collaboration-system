/*
 * Lưu cài đặt cá nhân ở trình duyệt (localStorage). Mọi nơi trong app đọc/ghi qua file này để:
 *   - Tách theo người dùng: khóa có dạng `kanban:<userId>:<key>`, hai tài khoản dùng chung một trình duyệt
 *     không thấy cài đặt của nhau.
 *   - Không bao giờ ném lỗi: chế độ riêng tư (Safari), hết dung lượng hoặc bị chặn localStorage đều chỉ
 *     khiến hàm trả `fallback` / bỏ qua việc ghi.
 *   - Không tin dữ liệu đã lưu: JSON hỏng, hoặc dữ liệu của phiên bản cũ có hình dạng khác đều bị `validate`
 *     loại bỏ, nhờ vậy giao diện không vỡ.
 * Chỉ lưu thứ không nhạy cảm (chế độ màu, id dự án đã ghim...). Không lưu token hay mật khẩu ở đây.
 */

const PREFIX = 'kanban';

/** Hàm kiểm tra: trả true nếu giá trị đúng kiểu mong muốn (type guard) */
export type PrefValidator<T> = (value: unknown) => value is T;

/** Khóa thật trong localStorage cho cài đặt của một người dùng. */
export function prefStorageKey(key: string, userId: string): string {
  return `${PREFIX}:${userId}:${key}`;
}

/** Khóa thật cho cài đặt dùng chung cả trình duyệt (không gắn với người dùng), ví dụ `kanban:lastTheme`. */
export function globalPrefStorageKey(key: string): string {
  return `${PREFIX}:${key}`;
}

function readByStorageKey<T>(storageKey: string, fallback: T, validate: PrefValidator<T>): T {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return validate(parsed) ? parsed : fallback;
  } catch {
    // localStorage bị chặn hoặc JSON hỏng → coi như chưa có gì
    return fallback;
  }
}

function writeByStorageKey(storageKey: string, value: unknown): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    // Hết dung lượng hoặc bị chặn: bỏ qua, cài đặt chỉ không được nhớ lần sau
  }
}

/** Đọc cài đặt của người dùng `userId`. Không có, hỏng hoặc sai kiểu thì trả `fallback`. */
export function readPref<T>(key: string, userId: string, fallback: T, validate: PrefValidator<T>): T {
  return readByStorageKey(prefStorageKey(key, userId), fallback, validate);
}

export function writePref(key: string, userId: string, value: unknown): void {
  writeByStorageKey(prefStorageKey(key, userId), value);
}

/** Cài đặt dùng chung cả trình duyệt. CHỈ dùng cho thứ không nhạy cảm và cần có trước khi biết ai đăng nhập (chế độ màu). */
export function readGlobalPref<T>(key: string, fallback: T, validate: PrefValidator<T>): T {
  return readByStorageKey(globalPrefStorageKey(key), fallback, validate);
}

export function writeGlobalPref(key: string, value: unknown): void {
  writeByStorageKey(globalPrefStorageKey(key), value);
}

/** Validator cho mảng chuỗi (ví dụ danh sách id đã ghim). */
export const isStringArray: PrefValidator<string[]> = (value): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
