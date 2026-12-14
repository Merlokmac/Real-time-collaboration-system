/*
 * Danh sách lịch sử hoạt động: của cả dự án (khung phụ của trang bảng) hoặc của MỘT thẻ (tab Hoạt động trong chi tiết
 * thẻ, khi có `taskId`). Dữ liệu và realtime nằm trong useActivity; câu chữ do utils/formatActivity dựng.
 *
 * Link thẻ: tên thẻ trong câu bấm được (`onOpenTask`) để mở thẻ đó trên bảng. Tắt link khi:
 *   - đang ở trong chi tiết thẻ (`taskId` có giá trị): câu viết "thẻ này", không có tên thẻ để bấm;
 *   - thẻ ĐÃ BỊ XÓA. Dòng `task.deleted` là bằng chứng, và nó làm mất hiệu lực link ở MỌI dòng cũ của thẻ đó
 *     (tạo, sửa, bình luận...), không chỉ dòng xóa: bấm vào sẽ ra "không tìm thấy". `deletedTaskIds` gom từ mọi log đã
 *     tải (log xóa luôn mới hơn các log cũ của thẻ nên nếu dòng cũ đã hiện thì dòng xóa cũng đã tải nếu có).
 *
 * Tên thẻ hiển thị ưu tiên tên HIỆN TẠI (`resolveTaskTitle`, tra trên bảng) hơn tên lúc ghi log (`meta.title`), nên thẻ đã
 * đổi tên vẫn hiện tên mới. Thẻ không có trên bảng (đang lọc, đã xóa) thì dùng `meta.title`.
 */
import { useMemo } from 'react';
import { getErrorMessage } from '../../api/client';
import { useActivity } from '../../hooks/useActivity';
import type { ActivityLog } from '../../types';
import { describeActivity, type FormatActivityOptions } from '../../utils/formatActivity';
import { formatDateTime, formatRelativeTime } from '../../utils/format';
import { Avatar } from '../common/Avatar';
import { Button } from '../common/Button';
import { ErrorMessage } from '../common/ErrorMessage';
import { Spinner } from '../common/Spinner';
import styles from './ActivityFeed.module.css';

interface ActivityFeedProps {
  projectId: string;
  /** Có giá trị: chỉ lịch sử của thẻ này (đang ở trong chi tiết thẻ) */
  taskId?: string;
  /** Vùng hiển thị đã được mở; lần đầu thành true thì bắt đầu tải */
  active: boolean;
  /** Tăng mỗi khi socket vừa vào xong phòng dự án */
  roomJoinSeq: number;
  /** Tên HIỆN TẠI của thẻ theo id (tra trên bảng); undefined nếu bảng không có thẻ đó */
  resolveTaskTitle?: (taskId: string) => string | undefined;
  /** Bấm tên thẻ: mở thẻ đó. Không truyền thì không có link. */
  onOpenTask?: (taskId: string) => void;
}

export function ActivityFeed({ projectId, taskId, active, roomJoinSeq, resolveTaskTitle, onOpenTask }: ActivityFeedProps) {
  const activity = useActivity({ projectId, taskId, active, roomJoinSeq });
  const { items, nextCursor, loading, error, loadingMore, loadMoreError } = activity;
  const inTask = taskId !== undefined;

  const deletedTaskIds = useMemo(() => {
    const ids = new Set<string>();
    for (const log of items) if (log.action === 'task.deleted') ids.add(log.entityId);
    return ids;
  }, [items]);

  const isEmpty = !loading && error === null && items.length === 0;

  return (
    <section className={styles.feed} aria-label={inTask ? 'Hoạt động của công việc' : 'Lịch sử hoạt động của dự án'}>
      {loading && (
        <p className={styles.status} role="status">
          <Spinner size="sm" label="Đang tải hoạt động" /> Đang tải hoạt động…
        </p>
      )}

      {error !== null && (
        <div className={styles.status}>
          <ErrorMessage>Không tải được lịch sử hoạt động. {getErrorMessage(error)}</ErrorMessage>
          <Button variant="secondary" className={styles.small} onClick={activity.reload}>
            Thử lại
          </Button>
        </div>
      )}

      {isEmpty && <p className={styles.empty}>{inTask ? 'Công việc này chưa có hoạt động nào.' : 'Chưa có hoạt động nào.'}</p>}

      {items.length > 0 && (
        <ul className={styles.list} aria-label="Danh sách hoạt động">
          {items.map((log) => (
            <ActivityItem
              key={log.id}
              log={log}
              inTask={inTask}
              deletedTaskIds={deletedTaskIds}
              resolveTaskTitle={resolveTaskTitle}
              onOpenTask={onOpenTask}
            />
          ))}
        </ul>
      )}

      {nextCursor !== null && (
        <div className={styles.more}>
          <Button variant="secondary" className={styles.small} onClick={activity.loadMore} loading={loadingMore}>
            Xem thêm
          </Button>
          {loadMoreError !== null && <ErrorMessage>Không tải thêm được hoạt động. {getErrorMessage(loadMoreError)} Bấm "Xem thêm" để thử lại.</ErrorMessage>}
        </div>
      )}
    </section>
  );
}

interface ActivityItemProps {
  log: ActivityLog;
  inTask: boolean;
  deletedTaskIds: ReadonlySet<string>;
  resolveTaskTitle?: (taskId: string) => string | undefined;
  onOpenTask?: (taskId: string) => void;
}

function ActivityItem({ log, inTask, deletedTaskIds, resolveTaskTitle, onOpenTask }: ActivityItemProps) {
  const isTaskLog = log.entityType === 'task';
  const options: FormatActivityOptions = { inTask, taskTitle: isTaskLog ? resolveTaskTitle?.(log.entityId) : undefined };
  const parts = describeActivity(log, options);
  // Link chỉ khi: có hàm mở thẻ, không ở trong chi tiết thẻ, và thẻ chưa bị xóa
  const linkable = isTaskLog && !inTask && onOpenTask !== undefined && !deletedTaskIds.has(log.entityId);

  return (
    <li className={styles.item}>
      <Avatar name={log.actor?.name ?? '?'} id={log.actorId} src={log.actor?.avatarUrl} size="sm" />
      <div className={styles.body}>
        <p className={styles.message}>
          {parts.map((part, index) => {
            if (typeof part === 'string') return part;
            return linkable ? (
              <button key={index} type="button" className={styles.taskLink} onClick={() => onOpenTask(log.entityId)}>
                {part.task}
              </button>
            ) : (
              <span key={index} className={styles.taskName}>
                {part.task}
              </span>
            );
          })}
        </p>
        <time dateTime={log.createdAt} title={formatDateTime(log.createdAt)} className={styles.time}>
          {formatRelativeTime(log.createdAt)}
        </time>
      </div>
    </li>
  );
}
