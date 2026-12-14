/*
 * Chế độ màu của người dùng đang đăng nhập.
 *
 * Luồng:
 *   1. main.tsx đã áp `kanban:lastTheme` từ trước khi React chạy (không nháy trắng).
 *   2. Ở đây, lựa chọn riêng của user (`kanban:<userId>:theme`) là nguồn chính; chưa có thì dùng lastTheme.
 *   3. Mỗi khi `theme` đổi: áp lên <html> và ghi đè sang lastTheme (để lần mở sau, kể cả trang đăng nhập, đúng màu).
 *   4. Người dùng bấm đổi: ghi thêm khóa riêng của user.
 *   5. Sự kiện `storage` (chỉ bắn ở các tab KHÁC): tab khác đổi chế độ thì tab này đổi theo.
 */
import { useCallback, useEffect, useState } from 'react';
import { globalPrefStorageKey, prefStorageKey, readPref, writePref } from '../utils/storage';
import {
  LAST_THEME_KEY,
  THEME_PREF_KEY,
  applyTheme,
  isThemeChoice,
  readLastTheme,
  writeLastTheme,
  type ThemeChoice,
} from '../utils/theme';

function resolveTheme(userId: string | undefined): ThemeChoice {
  const own = userId
    ? readPref<ThemeChoice | null>(THEME_PREF_KEY, userId, null, (v): v is ThemeChoice => isThemeChoice(v))
    : null;
  return own ?? readLastTheme();
}

export function useTheme(userId: string | undefined) {
  const [theme, setThemeState] = useState<ThemeChoice>(() => resolveTheme(userId));

  // Đổi tài khoản trong cùng một phiên: đọc lại lựa chọn của tài khoản mới (điều chỉnh state ngay lúc render, không dùng effect)
  const [themeOwner, setThemeOwner] = useState(userId);
  if (themeOwner !== userId) {
    setThemeOwner(userId);
    setThemeState(resolveTheme(userId));
  }

  useEffect(() => {
    applyTheme(theme);
    writeLastTheme(theme);
  }, [theme]);

  // Tab khác đổi chế độ
  useEffect(() => {
    const watchedKeys = [globalPrefStorageKey(LAST_THEME_KEY)];
    if (userId) watchedKeys.push(prefStorageKey(THEME_PREF_KEY, userId));

    function handleStorage(e: StorageEvent) {
      if (!e.key || !watchedKeys.includes(e.key)) return;
      // Đọc lại qua validate thay vì tin e.newValue
      setThemeState(resolveTheme(userId));
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [userId]);

  const setTheme = useCallback(
    (choice: ThemeChoice) => {
      setThemeState(choice);
      if (userId) writePref(THEME_PREF_KEY, userId, choice);
    },
    [userId],
  );

  return { theme, setTheme };
}
