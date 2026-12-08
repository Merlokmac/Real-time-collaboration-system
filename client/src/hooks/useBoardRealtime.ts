/*
 * Nhận sự kiện realtime của bảng (Socket.IO) và áp lên state của useBoard bằng các hàm thuần trong boardState.
 * Phần kết nối socket (realtime/socket.ts, RealtimeProvider) và server do Người 3 làm; hook này chỉ nghe sự kiện.
 *
 *   - Vào phòng dự án (`project:join`) khi bảng đã tải xong; rời phòng (`project:leave`) khi rời trang/đổi dự án.
 *     Chờ bảng tải xong mới vào phòng để các component con (ChatPanel) đã kịp đăng ký nghe `presence:updated`.
 *   - Mất kết nối rồi kết nối lại → vào phòng lại và tải lại bảng (có thể đã lỡ sự kiện trong lúc mất kết nối).
 *   - task:created / task:updated / task:moved / task:deleted → upsertTask / refreshTaskContent / applyTaskOrder /
 *     removeTask. Các hàm này idempotent, nên nhận lại sự kiện của chính thao tác mình (task:moved luôn được gửi
 *     cho cả người kéo) cũng không sai.
 *     NGOẠI LỆ: khi bảng đang lọc (`partial`) hoặc đang có request tải bảng bay (`loading`) thì KHÔNG áp thẳng mà
 *     gom lại thành một lần tải lại (~400ms). Lý do: (1) bảng lọc không có đủ thẻ, thẻ mới/đổi có thể không khớp
 *     bộ lọc nên chèn vào sẽ sai; (2) snapshot đang tải có thể cũ hơn sự kiện vừa áp, rồi `setData` ghi đè mất;
 *     (3) lúc chuyển từ lọc sang không lọc, bảng hiện vẫn là bản lọc cũ nên upsertTask sẽ chèn thẻ vào bảng thiếu.
 *   - column:created / column:updated / column:reordered / column:deleted → addColumn / updateColumn /
 *     reorderColumns / removeColumn (cũng idempotent).
 *   - project:access_revoked (bị xóa khỏi dự án) hoặc project:deleted → gọi `onAccessRevoked` để trang đưa về
 *     Dự án của tôi. (member:removed của chính mình đã đi kèm project:access_revoked từ server.)
 *
 *   - label:created / label:updated / label:deleted → upsertLabel / upsertLabel / removeLabel (idempotent; cập nhật
 *     cả board.labels lẫn bản sao nhúng trong mọi thẻ). Khác sự kiện thẻ: nhãn là thông tin cấp dự án và server
 *     luôn trả ĐỦ nhãn kể cả khi bảng đang lọc, nên áp thẳng cả khi `partial`. Chỉ khi đang có request tải bảng bay
 *     (`loading`) thì không áp (snapshot đang về có thể ghi đè) mà gom lại thành một lần tải lại.
 *     label:deleted còn báo `onLabelDeleted` để trang gỡ `?label=` khỏi URL nếu đang lọc theo nhãn đó.
 *
 *   - project:updated → `onProjectUpdated` (BoardPage gộp vào project, giữ role/memberCount). Người sửa không nhận
 *     sự kiện của chính mình (server loại socket họ) nên tự áp kết quả PATCH.
 *   - member:role_changed → nếu có dòng của MÌNH thì `onSelfRoleChanged(role)` (nút Cài đặt/Mời, quyền xóa bình
 *     luận đổi ngay). Server gửi cả cho người chuyển quyền, nên cả hai bên đều cập nhật. Luôn gọi `onMembersChanged`
 *     (kể cả khi không có dòng của mình): người làm và vai trò hiển thị ở chỗ khác cũng đổi theo.
 *   - member:removed → thẻ của người đó về "chưa giao" (unassignTasks) + `onMembersChanged` để danh sách thành
 *     viên (chọn người làm, bộ lọc) tải lại. member:joined cũng gọi `onMembersChanged`. Người bị xóa KHÔNG nhận
 *     member:removed (server đưa họ ra khỏi phòng trước), họ nhận project:access_revoked.
 *   - task:deleted → ngoài việc bỏ thẻ khỏi bảng còn báo `onTaskDeleted(taskId)` (TẤT CẢ trường hợp, kể cả khi bảng
 *     đang lọc/đang tải và sự kiện bị hoãn) để chi tiết thẻ đang mở biết thẻ vừa bị người khác xóa.
 *
 * Race vào phòng: `project:join` không có ack, và bảng được tải TRƯỚC khi vào phòng. Hook trả `roomJoinSeq`, tăng mỗi
 * khi socket ĐÃ vào phòng xong (xem `markRoomJoined`); các nơi tải dữ liệu riêng (bình luận của thẻ đang mở) tải lại khi
 * số này tăng để bù sự kiện đã lỡ.
 */
import { useEffect, useRef, useState } from 'react';
import type { UpdatedProject } from '../api/projects';
import { socket } from '../realtime/socket';
import type { Column, ColumnTaskOrder, Label, ProjectRole, Task } from '../types';
import {
  addColumn,
  applyTaskOrder,
  refreshTaskContent,
  removeColumn,
  removeLabel,
  removeTask,
  reorderColumns,
  unassignTasks,
  updateColumn,
  upsertLabel,
  upsertTask,
} from '../utils/boardState';
import type { BoardUpdater } from './useBoard';

/** Chờ gom các sự kiện thẻ dồn dập thành một lần tải lại */
const TASK_RELOAD_DELAY_MS = 400;

/**
 * Server không báo "đã vào phòng" (không có ack), chỉ phát `presence:updated` cho cả phòng sau khi vào xong. Nếu tín hiệu
 * đó không đến (server đổi, mạng chậm) thì sau chừng này ms coi như đã vào phòng để không treo vĩnh viễn.
 */
const ROOM_JOIN_FALLBACK_MS = 1200;

interface ColumnsReorderedPayload {
  projectId: string;
  columnIds: string[];
}

interface ColumnDeletedPayload {
  projectId: string;
  columnId: string;
  columnIds: string[];
}

interface TaskMovedPayload {
  task: Task;
  columns: ColumnTaskOrder[];
}

interface TaskDeletedPayload {
  taskId: string;
  columnId: string;
  taskIds: string[];
}

interface MemberRemovedPayload {
  projectId: string;
  userId: string;
  unassignedTaskIds: string[];
}

interface MemberRoleChangedPayload {
  projectId: string;
  changes: { userId: string; role: ProjectRole }[];
}

interface UseBoardRealtimeOptions {
  projectId: string;
  /** Bảng đã tải xong: lúc này mới vào phòng dự án */
  ready: boolean;
  /** Bảng đang hiện có thể thiếu thẻ (đang lọc): sự kiện thẻ → tải lại thay vì áp thẳng */
  partial: boolean;
  /** Đang có request tải bảng bay: sự kiện thẻ → tải lại sau khi xong */
  loading: boolean;
  applyUpdate: (updater: BoardUpdater) => void;
  reload: () => void;
  onAccessRevoked: () => void;
  /** Một nhãn vừa bị người khác xóa (để trang gỡ nó khỏi bộ lọc trên URL nếu đang lọc theo nhãn đó) */
  onLabelDeleted?: (labelId: string) => void;
  /** Người dùng hiện tại (để nhận ra dòng của mình trong member:role_changed) */
  currentUserId?: string;
  /** Người khác vừa sửa tên/mô tả dự án (bản ghi thô, thiếu role và memberCount) */
  onProjectUpdated?: (project: UpdatedProject) => void;
  /** Vai trò của MÌNH trong dự án vừa đổi */
  onSelfRoleChanged?: (role: ProjectRole) => void;
  /** Danh sách thành viên đã đổi (có người vào/bị xóa): nơi đang giữ bản sao cần tải lại */
  onMembersChanged?: () => void;
  /** Một thẻ vừa bị người khác xóa */
  onTaskDeleted?: (taskId: string) => void;
}

export function useBoardRealtime({
  projectId,
  ready,
  partial,
  loading,
  applyUpdate,
  reload,
  onAccessRevoked,
  onLabelDeleted,
  currentUserId,
  onProjectUpdated,
  onSelfRoleChanged,
  onMembersChanged,
  onTaskDeleted,
}: UseBoardRealtimeOptions): { roomJoinSeq: number } {
  // Tăng mỗi khi socket đã vào phòng dự án xong (xem đầu file)
  const [roomJoinSeq, setRoomJoinSeq] = useState(0);
  // Giữ callback mới nhất trong ref để effect không phải đăng ký lại mỗi lần render
  const onAccessRevokedRef = useRef(onAccessRevoked);
  const onLabelDeletedRef = useRef(onLabelDeleted);
  const memberHandlersRef = useRef({ currentUserId, onProjectUpdated, onSelfRoleChanged, onMembersChanged, onTaskDeleted });
  useEffect(() => {
    onAccessRevokedRef.current = onAccessRevoked;
    onLabelDeletedRef.current = onLabelDeleted;
    memberHandlersRef.current = { currentUserId, onProjectUpdated, onSelfRoleChanged, onMembersChanged, onTaskDeleted };
  });
  // `partial` và `loading` đổi liên tục theo bộ lọc / mỗi lần tải. Đưa vào deps của effect socket bên dưới thì mỗi lần
  // đổi sẽ rời phòng, vào lại phòng và tải lại bảng (vòng lặp). Nên chỉ đọc giá trị mới nhất qua ref.
  const gateRef = useRef({ partial, loading });
  useEffect(() => {
    gateRef.current = { partial, loading };
  });
  // Hẹn giờ gom nhiều sự kiện liên tiếp thành một lần tải lại; chỉ hủy khi rời trang / đổi dự án (cleanup effect socket)
  const reloadTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!ready) return;

    // Cờ "đã gửi project:join nhưng chưa biết đã vào phòng xong chưa". presence:updated đầu tiên của dự án này sau đó
    // (server phát sau khi socket.join xong) thì coi như đã vào: tăng roomJoinSeq. Nếu tín hiệu chậm quá
    // ROOM_JOIN_FALLBACK_MS thì tăng sớm (không treo vĩnh viễn) VÀ nhớ `lateSignalPending`: presence:updated đến SAU đó
    // (server chỉ chậm, join mới xong) tăng thêm đúng một lần nữa, vì lần tải lại do lần tăng sớm có thể đã chạy
    // trước khi vào phòng. Tải lại trang đầu idempotent nên tăng thừa chỉ tốn một request.
    let waitingForRoom = false;
    let lateSignalPending = false;
    let joinFallbackTimer: number | undefined;
    const markRoomJoined = () => {
      if (waitingForRoom) {
        waitingForRoom = false;
        window.clearTimeout(joinFallbackTimer);
        setRoomJoinSeq((n) => n + 1);
      } else if (lateSignalPending) {
        lateSignalPending = false;
        setRoomJoinSeq((n) => n + 1);
      }
    };
    const onJoinFallback = () => {
      if (!waitingForRoom) return;
      waitingForRoom = false;
      lateSignalPending = true;
      setRoomJoinSeq((n) => n + 1);
    };
    const join = () => {
      waitingForRoom = true;
      lateSignalPending = false;
      window.clearTimeout(joinFallbackTimer);
      joinFallbackTimer = window.setTimeout(onJoinFallback, ROOM_JOIN_FALLBACK_MS);
      socket.emit('project:join', projectId);
    };
    const onPresence = (payload: { projectId?: string }) => {
      if (payload?.projectId === projectId) markRoomJoined();
    };
    const handleReconnect = () => {
      join();
      reload();
    };

    /** Đang lọc hoặc đang tải: không áp sự kiện thẻ trực tiếp mà tải lại (xem đầu file). */
    const deferEvent = (respectPartial: boolean): boolean => {
      const { partial: isPartial, loading: isLoading } = gateRef.current;
      if (!isLoading && !(respectPartial && isPartial)) return false;
      window.clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = window.setTimeout(reload, TASK_RELOAD_DELAY_MS);
      return true;
    };
    const deferTaskEvent = () => deferEvent(true);
    /** Nhãn: chỉ hoãn khi đang tải bảng, KHÔNG hoãn khi đang lọc (nhãn luôn đủ trên bảng lọc). */
    const deferLabelEvent = () => deferEvent(false);

    // Sự kiện dự án khác (nếu socket còn ở phòng cũ) thì bỏ qua
    const onTaskCreated = (task: Task) => {
      if (task.projectId !== projectId || deferTaskEvent()) return;
      applyUpdate((b) => upsertTask(b, task));
    };
    const onTaskUpdated = (task: Task) => {
      if (task.projectId !== projectId || deferTaskEvent()) return;
      applyUpdate((b) => refreshTaskContent(b, task));
    };
    const onTaskMoved = ({ task, columns }: TaskMovedPayload) => {
      if (task.projectId !== projectId || deferTaskEvent()) return;
      // Thứ tự theo server; nội dung thẻ chỉ lấy khi không cũ hơn bản đang có
      applyUpdate((b) => refreshTaskContent(applyTaskOrder(b, columns), task));
    };
    const onTaskDeletedEvent = ({ taskId, columnId, taskIds }: TaskDeletedPayload) => {
      // Báo TRƯỚC khi hoãn: chi tiết thẻ đang mở phải biết thẻ đã mất dù bảng đang lọc / đang tải
      memberHandlersRef.current.onTaskDeleted?.(taskId);
      if (deferTaskEvent()) return;
      applyUpdate((b) => removeTask(b, taskId, { columnId, taskIds }));
    };
    // Cột: các hàm boardState đều idempotent (column:reordered gửi cả cho người kéo)
    const onColumnCreated = (column: Column) => {
      if (column.projectId === projectId) applyUpdate((b) => addColumn(b, column));
    };
    const onColumnUpdated = (column: Column) => {
      if (column.projectId === projectId) applyUpdate((b) => updateColumn(b, column));
    };
    const onColumnsReordered = (payload: ColumnsReorderedPayload) => {
      if (payload.projectId === projectId) applyUpdate((b) => reorderColumns(b, payload.columnIds));
    };
    const onColumnDeleted = (payload: ColumnDeletedPayload) => {
      if (payload.projectId === projectId) applyUpdate((b) => removeColumn(b, payload.columnId, payload.columnIds));
    };
    // Nhãn: label:created/updated mang Label đầy đủ; label:deleted chỉ có { labelId } (không có projectId, nhưng
    // removeLabel với id không có trên bảng thì không làm gì). Người thao tác không nhận sự kiện của chính mình.
    const onLabelUpserted = (label: Label) => {
      if (label.projectId !== projectId || deferLabelEvent()) return;
      applyUpdate((b) => upsertLabel(b, label));
    };
    const onLabelDeletedEvent = ({ labelId }: { labelId: string }) => {
      // Báo trang gỡ bộ lọc NGAY (cùng tick với removeLabel) kể cả khi bảng đang hoãn, để không có request
      // /board?labelId=<đã xóa> và không hiện "Không rõ" trong ô lọc nhãn.
      onLabelDeletedRef.current?.(labelId);
      if (deferLabelEvent()) return;
      applyUpdate((b) => removeLabel(b, labelId));
    };
    // Bị xóa khỏi dự án hoặc dự án bị xóa → không còn xem được bảng này nữa
    const onAccessRevoked = (payload: { projectId: string }) => {
      if (payload.projectId === projectId) onAccessRevokedRef.current();
    };
    // Dự án: sự kiện mang bản ghi thô { id, name, description, ... }, lọc theo id
    const onProjectUpdatedEvent = (project: UpdatedProject) => {
      if (project?.id === projectId) memberHandlersRef.current.onProjectUpdated?.(project);
    };
    const onMemberRoleChanged = ({ projectId: pid, changes }: MemberRoleChangedPayload) => {
      if (pid !== projectId) return;
      const { currentUserId: me, onSelfRoleChanged: notify, onMembersChanged: membersChanged } = memberHandlersRef.current;
      membersChanged?.();
      const mine = changes.find((c) => c.userId === me);
      if (mine) notify?.(mine.role);
    };
    const onMemberRemoved = ({ projectId: pid, unassignedTaskIds }: MemberRemovedPayload) => {
      if (pid !== projectId) return;
      memberHandlersRef.current.onMembersChanged?.();
      // Chỉ hoãn khi đang tải bảng (lần tải đó sẽ có dữ liệu mới); đang lọc vẫn áp thẳng được vì chỉ bỏ người phụ trách
      if (deferLabelEvent()) return;
      applyUpdate((b) => unassignTasks(b, unassignedTaskIds));
    };
    const onMemberJoined = ({ projectId: pid }: { projectId: string }) => {
      if (pid === projectId) memberHandlersRef.current.onMembersChanged?.();
    };

    if (socket.connected) {
      join();
      // Bảng được tải TRƯỚC khi vào phòng, nên sự kiện phát ra trong khoảng giữa hai việc đó bị lỡ.
      // Tải lại một lần sau khi đã xin vào phòng để bù (nếu chưa kết nối thì handleReconnect sẽ làm việc này).
      reload();
    }
    socket.on('connect', handleReconnect);
    socket.on('presence:updated', onPresence);
    socket.on('task:created', onTaskCreated);
    socket.on('task:updated', onTaskUpdated);
    socket.on('task:moved', onTaskMoved);
    socket.on('task:deleted', onTaskDeletedEvent);
    socket.on('column:created', onColumnCreated);
    socket.on('column:updated', onColumnUpdated);
    socket.on('column:reordered', onColumnsReordered);
    socket.on('column:deleted', onColumnDeleted);
    socket.on('label:created', onLabelUpserted);
    socket.on('label:updated', onLabelUpserted);
    socket.on('label:deleted', onLabelDeletedEvent);
    socket.on('project:access_revoked', onAccessRevoked);
    socket.on('project:deleted', onAccessRevoked);
    socket.on('project:updated', onProjectUpdatedEvent);
    socket.on('member:role_changed', onMemberRoleChanged);
    socket.on('member:removed', onMemberRemoved);
    socket.on('member:joined', onMemberJoined);

    return () => {
      window.clearTimeout(reloadTimerRef.current);
      window.clearTimeout(joinFallbackTimer);
      waitingForRoom = false;
      lateSignalPending = false;
      socket.emit('project:leave', projectId);
      socket.off('connect', handleReconnect);
      socket.off('presence:updated', onPresence);
      socket.off('task:created', onTaskCreated);
      socket.off('task:updated', onTaskUpdated);
      socket.off('task:moved', onTaskMoved);
      socket.off('task:deleted', onTaskDeletedEvent);
      socket.off('column:created', onColumnCreated);
      socket.off('column:updated', onColumnUpdated);
      socket.off('column:reordered', onColumnsReordered);
      socket.off('column:deleted', onColumnDeleted);
      socket.off('label:created', onLabelUpserted);
      socket.off('label:updated', onLabelUpserted);
      socket.off('label:deleted', onLabelDeletedEvent);
      socket.off('project:access_revoked', onAccessRevoked);
      socket.off('project:deleted', onAccessRevoked);
      socket.off('project:updated', onProjectUpdatedEvent);
      socket.off('member:role_changed', onMemberRoleChanged);
      socket.off('member:removed', onMemberRemoved);
      socket.off('member:joined', onMemberJoined);
    };
  }, [projectId, ready, applyUpdate, reload]);

  return { roomJoinSeq };
}
