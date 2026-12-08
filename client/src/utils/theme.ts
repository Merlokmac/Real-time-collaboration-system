/*
 * Chế độ màu: 'light' (Sáng), 'dark' (Tối), 'system' (Theo hệ điều hành).
 *
 * Cách áp dụng: đặt thuộc tính data-theme trên <html>.
 *   - 'light' / 'dark' → data-theme="light" / "dark" (variables.css ưu tiên lựa chọn này).
 *   - 'system'         → bỏ data-theme; khối @media (prefers-color-scheme: dark) trong variables.css tự theo hệ điều hành,
 *                        nên đổi chế độ của hệ điều hành là giao diện đổi ngay, không cần JS lắng nghe.
 *
 * Lưu ở hai nơi (xem utils/storage.ts):
 *   - `kanban:<userId>:theme`: lựa chọn của từng tài khoản (nguồn chính sau khi đăng nhập).
 *   - `kanban:lastTheme`: bản sao dùng chung cả trình duyệt. LÀ NGOẠI LỆ CÓ CHỦ Ý của quy tắc "lưu theo user":
 *     chế độ màu không nhạy cảm, và main.tsx cần đọc nó TRƯỚC khi biết ai đăng nhập để không nháy nền trắng
 *     (kể cả ở trang đăng nhập).
 */
import { readGlobalPref, writeGlobalPref, type PrefValidator } from './storage';

export type ThemeChoice = 'light' | 'dark' | 'system';

export const THEME_PREF_KEY = 'theme';
export const LAST_THEME_KEY = 'lastTheme';

export const isThemeChoice: PrefValidator<ThemeChoice> = (value): value is ThemeChoice =>
  value === 'light' || value === 'dark' || value === 'system';

/** Đặt data-theme trên <html> theo lựa chọn. */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = choice;
  }
}

/** Lựa chọn gần nhất của trình duyệt này (mặc định: theo hệ thống). */
export function readLastTheme(): ThemeChoice {
  return readGlobalPref(LAST_THEME_KEY, 'system', isThemeChoice);
}

export function writeLastTheme(choice: ThemeChoice): void {
  writeGlobalPref(LAST_THEME_KEY, choice);
}

/** Thứ tự đổi chế độ khi bấm: Theo hệ thống → Sáng → Tối → Theo hệ thống (dùng chung cho nút trên Header và bảng lệnh). */
export const NEXT_THEME: Record<ThemeChoice, ThemeChoice> = { system: 'light', light: 'dark', dark: 'system' };
export const THEME_LABEL: Record<ThemeChoice, string> = { system: 'Theo hệ thống', light: 'Sáng', dark: 'Tối' };
