/*
 * Nghe sự kiện bình luận realtime cho THẺ ĐANG MỞ (comment:created / comment:updated / comment:deleted).
 *
 * Vì sao không nằm trong useBoardRealtime: server phát sự kiện cho CẢ PHÒNG DỰ ÁN, không riêng thẻ đang mở, nên
 * bộ nghe này chỉ được gắn khi chi tiết thẻ mở (CommentList) và lọc theo `taskId` của thẻ đó.
 *
 *   - comment:created / comment:updated gửi đủ bình luận (có taskId); comment:deleted gửi { taskId, commentId }.
 *   - Server không gửi lại cho socket của chính người thao tác (x-socket-id), nên người gửi tự thêm bình luận của
 *     mình từ phản hồi API. Nếu sự kiện vẫn đến (ví dụ từ tab khác của cùng người dùng) thì addComment bỏ qua vì đã có
 *     cùng id, nên không hiện đôi.
 *   - Mất kết nối rồi kết nối lại: tải lại trang đầu (có thể đã lỡ bình luận hoặc sự kiện xóa). Bình luận đang gửi
 *     dở (pending) được giữ nguyên.
 *   - Race vào phòng: trang đầu được tải TRƯỚC khi socket vào phòng dự án (`project:join` không có ack), nên sự kiện
 *     phát giữa hai việc đó bị lỡ. useBoardRealtime tăng `roomJoinSeq` mỗi khi đã vào phòng xong; mỗi lần số này tăng
 *     thì tải lại trang đầu để bù. Cố ý GIỮ CẢ lần tải lại ở `connect` (idempotent): không phụ thuộc hoàn toàn vào
 *     `presence:updated`, tín hiệu mà useBoardRealtime dùng để đoán đã vào phòng và có thể đổi phía server.
 *
 * Callback đưa vào qua ref để không phải đăng ký lại socket mỗi lần state đổi.
 */
import { useEffect, useRef } from 'react';
import type { Comment } from '../types';
import { socket } from '../realtime/socket';

export interface TaskCommentsRealtimeHandlers {
  applyCreated: (comment: Comment) => void;
  applyUpdated: (comment: Comment) => void;
  applyDeleted: (commentId: string) => void;
  reloadFirstPage: () => void;
}

interface CommentDeletedPayload {
  taskId: string;
  commentId: string;
}

export function useTaskCommentsRealtime(taskId: string, handlers: TaskCommentsRealtimeHandlers, roomJoinSeq: number) {
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  // Vừa vào (hoặc vào lại) phòng dự án xong → tải lại trang đầu. Bỏ qua giá trị lúc mount: trang đầu đang được tải rồi.
  const seenJoinSeqRef = useRef(roomJoinSeq);
  useEffect(() => {
    if (seenJoinSeqRef.current === roomJoinSeq) return;
    seenJoinSeqRef.current = roomJoinSeq;
    handlersRef.current.reloadFirstPage();
  }, [roomJoinSeq]);

  useEffect(() => {
    const onCreated = (comment: Comment) => {
      if (comment.taskId === taskId) handlersRef.current.applyCreated(comment);
    };
    const onUpdated = (comment: Comment) => {
      if (comment.taskId === taskId) handlersRef.current.applyUpdated(comment);
    };
    const onDeleted = (payload: CommentDeletedPayload) => {
      if (payload.taskId === taskId) handlersRef.current.applyDeleted(payload.commentId);
    };
    // Sự kiện có thể đã mất trong lúc ngắt kết nối: tải lại trang đầu để bù
    const onConnect = () => handlersRef.current.reloadFirstPage();

    socket.on('comment:created', onCreated);
    socket.on('comment:updated', onUpdated);
    socket.on('comment:deleted', onDeleted);
    socket.on('connect', onConnect);
    return () => {
      socket.off('comment:created', onCreated);
      socket.off('comment:updated', onUpdated);
      socket.off('comment:deleted', onDeleted);
      socket.off('connect', onConnect);
    };
  }, [taskId]);
}
