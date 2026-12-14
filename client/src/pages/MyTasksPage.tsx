/*
 * Trang "Việc của tôi" (/my-tasks): thẻ được giao cho mình ở mọi dự án mình còn là thành viên.
 *
 * Bộ lọc: tab Đang làm / Đã xong / Tất cả (status) + ô "Chỉ quá hạn". URL là nguồn sự thật (?status=&overdue=1), nên tải
 * lại trang hay gửi đường dẫn vẫn giữ bộ lọc; xem utils/myTasksFilter.ts.
 *
 * "Chỉ quá hạn" bị khóa ở tab Đã xong: việc đã hoàn thành không thể quá hạn, và server BỎ QUA `status` khi overdue=true
 * (luôn trả việc quá hạn chưa xong), nên kết hợp hai thứ sẽ cho kết quả không phải việc đã xong. Đổi sang tab Đã xong
 * thì tự bỏ tick (normalizeMyTasksFilter).
 *
 * Tải dữ liệu giống ProjectsPage: mỗi bộ lọc là một request có AbortController (kết quả về muộn của lần đổi trước không
 * ghi đè lần sau); "đang tải" suy ra từ việc kết quả đang có thuộc về request nào (`result.key !== requestKey`), và trong
 * lúc chờ vẫn hiện danh sách cũ (làm mờ) để trang không nhảy.
 *
 * Server không phân trang, tối đa 100 thẻ một lần: đủ 100 thì ghi chú rằng có thể còn việc chưa hiện.
 */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getErrorMessage } from '../api/client';
import { listMyTasks, MY_TASKS_LIMIT, type MyTaskStatus } from '../api/myTasks';
import { Button } from '../components/common/Button';
import { ErrorMessage } from '../components/common/ErrorMessage';
import { Spinner } from '../components/common/Spinner';
import { PageContainer } from '../components/layout/AppLayout';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import type { MyTask } from '../types';
import { textColorOn } from '../utils/color';
import { formatDueDay } from '../utils/dates';
import { normalizeMyTasksFilter, parseMyTasksFilter, writeMyTasksFilter } from '../utils/myTasksFilter';
import styles from './MyTasksPage.module.css';

type Result = { key: string; items: MyTask[]; error?: undefined } | { key: string; items?: undefined; error: string };

const TABS: { status: MyTaskStatus; label: string }[] = [
  { status: 'open', label: 'Đang làm' },
  { status: 'done', label: 'Đã xong' },
  { status: 'all', label: 'Tất cả' },
];

export function MyTasksPage() {
  useDocumentTitle('Việc của tôi');
  const [searchParams, setSearchParams] = useSearchParams();
  const { status, overdue } = parseMyTasksFilter(searchParams);

  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  // Danh sách thành công gần nhất, để hiện trong lúc tải lần tiếp theo
  const [lastItems, setLastItems] = useState<MyTask[] | null>(null);

  const requestKey = `${status}#${overdue}#${reloadKey}`;

  useEffect(() => {
    const controller = new AbortController();
    listMyTasks({ status, overdue }, { signal: controller.signal })
      .then((items) => {
        setResult({ key: requestKey, items });
        setLastItems(items);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setResult({ key: requestKey, error: getErrorMessage(err) });
      });
    return () => controller.abort();
  }, [status, overdue, requestKey]);

  const loading = result?.key !== requestKey;
  const error = !loading ? result?.error : undefined;
  const items = !loading && result?.items ? result.items : lastItems;

  function changeFilter(patch: Partial<{ status: MyTaskStatus; overdue: boolean }>) {
    // Đọc URL mới nhất (prev) rồi chỉ sửa phần của mình; replace để Back không phải lùi qua từng lần bấm tab
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        writeMyTasksFilter(next, normalizeMyTasksFilter({ ...parseMyTasksFilter(prev), ...patch }));
        return next;
      },
      { replace: true },
    );
  }

  function renderEmpty() {
    let message: string;
    if (overdue) message = 'Không có việc nào quá hạn.';
    else if (status === 'done') message = 'Chưa có việc nào đã hoàn thành.';
    else if (status === 'all') message = 'Chưa có việc nào được giao cho bạn.';
    else message = 'Bạn không có việc nào đang làm.';
    return (
      <div className={styles.empty}>
        <p>{message}</p>
        <p className={styles.muted}>Việc được giao cho bạn ở mọi dự án sẽ hiện ở đây.</p>
        <Link to="/projects">← Về Dự án của tôi</Link>
      </div>
    );
  }

  function renderList() {
    if (loading && !items) {
      return (
        <div className={styles.center}>
          <Spinner size="lg" label="Đang tải việc của bạn" />
        </div>
      );
    }
    if (error) {
      return (
        <div className={styles.errorBox}>
          <ErrorMessage>Không tải được danh sách việc. {error}</ErrorMessage>
          <Button variant="secondary" onClick={() => setReloadKey((k) => k + 1)}>
            Thử lại
          </Button>
        </div>
      );
    }
    if (!items || items.length === 0) return renderEmpty();

    return (
      <>
        <ul className={`${styles.list} ${loading ? styles.stale : ''}`} aria-busy={loading} aria-label="Việc của tôi">
          {items.map((task) => (
            <li key={task.id}>
              <TaskRow task={task} />
            </li>
          ))}
        </ul>
        {items.length >= MY_TASKS_LIMIT && !loading && (
          <p className={styles.limitNote} role="status">
            Chỉ hiển thị {MY_TASKS_LIMIT} việc gần hạn nhất. Có thể còn việc khác chưa hiện; hãy mở từng dự án để xem đầy đủ.
          </p>
        )}
      </>
    );
  }

  return (
    <PageContainer>
      <div className={styles.page}>
        <div className={styles.titleRow}>
          <h1>Việc của tôi</h1>
          {items && !error && (
            <span className={styles.count} aria-live="polite">
              {loading ? 'Đang tải…' : `${items.length} việc`}
            </span>
          )}
        </div>

        <div className={styles.toolbar}>
          <div className={styles.tabs} role="group" aria-label="Trạng thái việc">
            {TABS.map((tab) => (
              <button
                key={tab.status}
                type="button"
                className={`${styles.tab} ${status === tab.status ? styles.tabActive : ''}`}
                aria-pressed={status === tab.status}
                onClick={() => changeFilter({ status: tab.status })}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label className={`${styles.check} ${status === 'done' ? styles.checkDisabled : ''}`}>
            <input
              type="checkbox"
              checked={overdue}
              disabled={status === 'done'}
              onChange={(e) => changeFilter({ overdue: e.target.checked })}
            />
            Chỉ quá hạn
          </label>
          {status === 'done' && <span className={styles.muted}>Việc đã xong không thể quá hạn.</span>}
          {overdue && status !== 'done' && <span className={styles.muted}>Chỉ tính việc chưa hoàn thành.</span>}
        </div>

        {renderList()}
      </div>
    </PageContainer>
  );
}

/** Một việc: bấm vào mở thẻ đó trong bảng của dự án (`?task=` mở chi tiết thẻ). */
function TaskRow({ task }: { task: MyTask }) {
  return (
    <Link to={`/projects/${task.project.id}?task=${task.id}`} className={`${styles.row} ${task.isOverdue ? styles.rowOverdue : ''}`}>
      <span className={styles.rowTitle}>{task.title}</span>
      <span className={styles.rowMeta}>
        <span className={styles.project}>{task.project.name}</span>
        <span className={styles.column}>
          {task.column.name}
          {task.column.isDone ? ' ✓' : ''}
        </span>
        {task.dueDate && (
          <span className={`${styles.due} ${task.isOverdue ? styles.overdue : ''}`}>
            Hạn <time dateTime={task.dueDate}>{formatDueDay(task.dueDate)}</time>
            {task.isOverdue && <strong> · Quá hạn</strong>}
          </span>
        )}
      </span>
      {task.labels.length > 0 && (
        <ul className={styles.labels} aria-label="Nhãn">
          {task.labels.map((label) => (
            <li key={label.id} className={styles.label} style={{ background: label.color, color: textColorOn(label.color) }}>
              {label.name}
            </li>
          ))}
        </ul>
      )}
    </Link>
  );
}
