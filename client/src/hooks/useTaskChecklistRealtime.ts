/*
 * Nghe sự kiện `checklist:updated` cho THẺ ĐANG MỞ trong TaskDetail.
 *
 * - Server phát `checklist:updated` tới CẢ phòng dự án với payload `{ taskId, items }` (không có `projectId`,
 *   `total`, `done`) và loại socket của chính người thao tác (`exceptSocketId`).
 * - Lọc bắt buộc theo `payload.taskId === taskId`.
 * - Tải lại khi `roomJoinSeq` tăng (vừa vào xong phòng dự án, bù sự kiện lỡ giữa lúc GET và project:join)
 *   VÀ khi `socket.on('connect')` (sau khi mất mạng nối lại).
 */
import { useEffect, useRef } from 'react';
import { socket } from '../realtime/socket';
import type { ChecklistItem } from '../types';

export interface TaskChecklistRealtimeHandlers {
  applySnapshot: (items: ChecklistItem[]) => void;
  reload: () => void;
}

interface ChecklistUpdatedPayload {
  taskId?: string;
  items?: ChecklistItem[];
}

export function useTaskChecklistRealtime(
  taskId: string,
  handlers: TaskChecklistRealtimeHandlers,
  roomJoinSeq: number,
) {
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  // Bỏ qua giá trị roomJoinSeq lúc mount (lần tải đầu đang chạy sẵn trong useTaskChecklist)
  const seenJoinSeqRef = useRef(roomJoinSeq);
  useEffect(() => {
    if (seenJoinSeqRef.current === roomJoinSeq) return;
    seenJoinSeqRef.current = roomJoinSeq;
    handlersRef.current.reload();
  }, [roomJoinSeq]);

  useEffect(() => {
    const onUpdated = (payload: ChecklistUpdatedPayload) => {
      if (payload?.taskId === taskId && Array.isArray(payload.items)) {
        handlersRef.current.applySnapshot(payload.items);
      }
    };
    const onConnect = () => handlersRef.current.reload();

    socket.on('checklist:updated', onUpdated);
    socket.on('connect', onConnect);
    return () => {
      socket.off('checklist:updated', onUpdated);
      socket.off('connect', onConnect);
    };
  }, [taskId]);
}
