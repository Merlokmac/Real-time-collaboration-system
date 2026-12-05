/*
 * Khung chung cho mọi trang sau khi đăng nhập: Header ở trên, dải cảnh báo mất kết nối realtime, nội dung trang
 * render vào <Outlet />.
 * Dùng làm "layout route" trong App.tsx nên Header không bị mount lại khi chuyển trang.
 *
 * Chế độ màu (useTheme) được giữ ở đây rồi truyền xuống Header và bảng lệnh Ctrl+K: mỗi lần gọi useTheme là một state
 * riêng, nếu hai nơi tự gọi thì đổi ở nơi này, nơi kia vẫn hiển thị chế độ cũ.
 * Bảng lệnh mount ở đây (chỉ có ở trang đã đăng nhập) nên trang đăng nhập không bị chặn Ctrl+K của trình duyệt.
 */
import type { ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import { CommandPalette } from '../command/CommandPalette';
import { ConnectionBanner } from './ConnectionBanner';
import { Header } from './Header';
import styles from './AppLayout.module.css';

export function AppLayout() {
  const { user } = useAuth();
  const { theme, setTheme } = useTheme(user?.id);
  return (
    <div className={styles.shell}>
      <Header theme={theme} setTheme={setTheme} />
      <CommandPalette theme={theme} setTheme={setTheme} />
      <ConnectionBanner />
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}

/** Khung nội dung có lề và giới hạn chiều rộng, dùng cho các trang thường (không dùng cho bảng Kanban). */
export function PageContainer({ children }: { children: ReactNode }) {
  return <div className={styles.container}>{children}</div>;
}
