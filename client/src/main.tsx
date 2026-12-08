import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/global.css';
import App from './App.tsx';
import { applyTheme, readLastTheme } from './utils/theme';

// Áp chế độ màu TRƯỚC khi React vẽ lần đầu để người đã chọn Tối không bị nháy nền trắng (kể cả ở trang đăng nhập).
// Lấy từ `kanban:lastTheme` vì lúc này chưa biết ai đăng nhập (xem utils/theme.ts).
applyTheme(readLastTheme());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
