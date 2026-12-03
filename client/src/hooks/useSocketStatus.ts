/*
 * Trạng thái kết nối Socket.IO cho giao diện (chỉ báo "mất kết nối", client/CLAUDE.md mục 8).
 *
 * `connected` đọc thẳng từ socket bằng useSyncExternalStore (nguồn sự thật là socket, không sao chép vào state riêng).
 * `offline` (nên hiện cảnh báo) là:
 *   - đã từng kết nối rồi mất: hiện NGAY, vì khi đó người dùng đang xem dữ liệu có thể cũ;
 *   - chưa từng kết nối: chờ INITIAL_GRACE_MS rồi mới hiện, để lúc mới mở trang (socket đang bắt tay) không nháy cảnh báo;
 *   - `fatal` khác null: hiện ngay (xem dưới).
 *
 * Mất kết nối thường: socket.io tự nối lại, và mỗi lần nối lại các hook realtime tải lại dữ liệu → chỉ cần báo.
 * Nhưng có hai trường hợp socket KHÔNG tự nối lại (`socket.active === false`), kẹt mãi nếu chỉ báo "đang thử lại":
 *   - 'auth': server từ chối bắt tay (middleware `io.use` trong server/src/realtime/socket.ts gọi next(new Error('UNAUTHORIZED'))
 *     khi phiên hết hạn / không có phiên) → sự kiện `connect_error` với message 'UNAUTHORIZED' và socket.io hủy việc nối lại.
 *   - 'closed': server chủ động ngắt (`disconnect` với lý do 'io server disconnect'), socket.io cũng không nối lại.
 * Lỗi mạng/server tắt (connect_error nhưng `socket.active` vẫn true) thì socket.io vẫn đang thử lại: không phải fatal.
 * `fatal` được xóa khi kết nối lại thành công.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { socket } from '../realtime/socket';

/** Chờ bao lâu cho lần kết nối đầu tiên trước khi coi là mất kết nối */
const INITIAL_GRACE_MS = 2000;

export type SocketFatal = 'auth' | 'closed' | null;

function subscribe(onChange: () => void) {
  socket.on('connect', onChange);
  socket.on('disconnect', onChange);
  return () => {
    socket.off('connect', onChange);
    socket.off('disconnect', onChange);
  };
}

const getSnapshot = () => socket.connected;

export function useSocketStatus(): { connected: boolean; offline: boolean; fatal: SocketFatal } {
  const connected = useSyncExternalStore(subscribe, getSnapshot);
  const [everConnected, setEverConnected] = useState(connected);
  const [graceOver, setGraceOver] = useState(false);
  const [fatal, setFatal] = useState<SocketFatal>(null);

  // Đổi state ngay lúc render là cách React khuyến nghị cho state dẫn xuất (cùng cách dùng ở BoardPage)
  if (connected && !everConnected) setEverConnected(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setGraceOver(true), INITIAL_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onConnect = () => setFatal(null);
    const onConnectError = (err: Error) => {
      // active = false: socket.io đã bỏ việc nối lại (bị từ chối bắt tay); true: lỗi mạng, vẫn đang thử lại
      if (!socket.active) setFatal(err.message === 'UNAUTHORIZED' ? 'auth' : 'closed');
    };
    const onDisconnect = (reason: string) => {
      if (reason === 'io server disconnect') setFatal('closed');
    };
    socket.on('connect', onConnect);
    socket.on('connect_error', onConnectError);
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('connect', onConnect);
      socket.off('connect_error', onConnectError);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  const offline = !connected && (everConnected || graceOver || fatal !== null);
  return { connected, offline, fatal: connected ? null : fatal };
}
