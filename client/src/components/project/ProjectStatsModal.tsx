/*
 * Hộp thoại Thống kê dự án (GET /projects/:projectId/stats — mở được cho cả OWNER và MEMBER).
 *
 * - Dựng hoàn toàn bằng CSS thuần (không cài thư viện biểu đồ), chữ đạt tương phản WCAG AA+ qua
 *   --color-success-text / --color-warning-text / --color-danger-text.
 * - Số liệu luôn tính trên TOÀN BỘ dự án (không phụ thuộc bộ lọc bảng) nên hiển thị phụ đề rõ và cảnh báo nhẹ
 *   khi `boardPartial === true`.
 * - Không có sự kiện socket riêng: tự gọi API khi mở (AbortController) và cung cấp nút "Làm mới" (giữ số liệu cũ
 *   trong lúc tải lại để không nháy màn hình).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getErrorMessage } from '../../api/client';
import { getProjectStats } from '../../api/stats';
import type { ProjectStats } from '../../types';
import {
  assigneeSegments,
  columnBarPercent,
  columnSharePercent,
  maxColumnCount,
  sortAssigneesForDisplay,
} from '../../utils/statsFormat';
import { Avatar } from '../common/Avatar';
import { Button } from '../common/Button';
import { ErrorMessage } from '../common/ErrorMessage';
import { Modal } from '../common/Modal';
import { Spinner } from '../common/Spinner';
import styles from './ProjectStatsModal.module.css';

interface ProjectStatsModalProps {
  projectId: string;
  projectName: string;
  /** Bảng hiện đang bật bộ lọc URL (số liệu thống kê vẫn tính trên toàn dự án) */
  boardPartial: boolean;
  onClose: () => void;
}

export function ProjectStatsModal({ projectId, projectName, boardPartial, onClose }: ProjectStatsModalProps) {
  const [stats, setStats] = useState<ProjectStats | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadStats = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    getProjectStats(projectId, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setStats(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err);
      })
      .finally(() => {
        if (abortRef.current === controller) {
          setRefreshing(false);
        }
      });
  }, [projectId]);

  useEffect(() => {
    loadStats();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadStats]);

  function handleRetry() {
    setError(null);
    loadStats();
  }

  function handleRefresh() {
    setRefreshing(true);
    setError(null);
    loadStats();
  }

  const loading = stats === null && error === null;
  const isNotFound = error instanceof ApiError && error.status === 404;

  let body;
  if (loading) {
    body = (
      <div className={styles.center}>
        <Spinner size="lg" label="Đang tải thống kê dự án…" />
      </div>
    );
  } else if (error !== null && !stats) {
    body = (
      <div className={styles.errorState}>
        <ErrorMessage>
          {isNotFound
            ? 'Dự án không tồn tại hoặc bạn không còn quyền.'
            : `Không tải được thống kê dự án. ${getErrorMessage(error)}`}
        </ErrorMessage>
        {!isNotFound && (
          <Button variant="secondary" onClick={handleRetry}>
            Thử lại
          </Button>
        )}
      </div>
    );
  } else if (stats) {
    const colMax = maxColumnCount(stats.byColumn);
    const assignees = sortAssigneesForDisplay(stats.byAssignee);
    const allUnassigned = assignees.length > 0 && assignees.every((m) => m.total === 0);

    body = (
      <div className={`${styles.body} ${refreshing ? styles.dimmed : ''}`}>
        <p className={styles.subtitle}>Số liệu tính trên toàn bộ công việc của dự án.</p>

        {boardPartial && (
          <p className={styles.filterNote} role="note">
            Bảng hiện đang bật bộ lọc; số liệu dưới đây vẫn tính trên toàn bộ dự án.
          </p>
        )}

        {error !== null && (
          <ErrorMessage>
            {isNotFound
              ? 'Dự án không tồn tại hoặc bạn không còn quyền.'
              : `Không làm mới được số liệu. ${getErrorMessage(error)}`}
          </ErrorMessage>
        )}

        <section className={styles.progressBox} aria-label="Tiến độ hoàn thành dự án">
          <div className={styles.progressHeader}>
            <span className={styles.progressLabel}>Tiến độ hoàn thành</span>
            <strong className={styles.progressPercent}>{stats.completionRate}%</strong>
          </div>
          <div
            className={styles.progressTrack}
            role="progressbar"
            aria-label="Tỷ lệ công việc đã hoàn thành"
            aria-valuenow={stats.completionRate}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className={styles.progressFill} style={{ width: `${stats.completionRate}%` }} />
          </div>
          <p className={styles.progressMeta}>
            {stats.done} / {stats.total} công việc đã hoàn thành
          </p>
        </section>

        <section className={styles.kpiGrid} aria-label="Chỉ số tổng quan">
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>Tổng số thẻ</span>
            <strong className={styles.kpiValue}>{stats.total}</strong>
          </div>
          <div className={`${styles.kpiCard} ${styles.kpiSuccess}`}>
            <span className={styles.kpiLabel}>Hoàn thành</span>
            <strong className={`${styles.kpiValue} ${styles.textSuccess}`}>{stats.done}</strong>
          </div>
          <div className={`${styles.kpiCard} ${stats.overdue > 0 ? styles.kpiDanger : ''}`}>
            <span className={styles.kpiLabel}>Quá hạn</span>
            <strong className={`${styles.kpiValue} ${stats.overdue > 0 ? styles.textDanger : ''}`}>
              {stats.overdue}
            </strong>
          </div>
          <div className={`${styles.kpiCard} ${stats.dueSoon > 0 ? styles.kpiWarning : ''}`}>
            <span className={styles.kpiLabel}>Sắp đến hạn (7 ngày)</span>
            <strong className={`${styles.kpiValue} ${stats.dueSoon > 0 ? styles.textWarning : ''}`}>
              {stats.dueSoon}
            </strong>
          </div>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>Chưa giao</span>
            <strong className={styles.kpiValue}>{stats.unassigned}</strong>
          </div>
        </section>

        {stats.total === 0 ? (
          <div className={styles.emptyBox}>
            Dự án chưa có công việc nào. Tạo thẻ trên bảng để xem biểu đồ phân bố theo cột và theo thành viên.
          </div>
        ) : (
          <>
            <section className={styles.chartSection} aria-labelledby="stats-by-column-heading">
              <h3 id="stats-by-column-heading" className={styles.sectionTitle}>
                Phân bố theo cột
              </h3>
              {stats.byColumn.length === 0 ? (
                <p className={styles.muted}>Dự án chưa có cột nào.</p>
              ) : (
                <ul className={styles.barList}>
                  {stats.byColumn.map((col) => {
                    const widthPercent = columnBarPercent(col.count, colMax);
                    const sharePercent = columnSharePercent(col.count, stats.total);
                    return (
                      <li key={col.columnId} className={styles.barRow}>
                        <div className={styles.barRowHead}>
                          <span className={styles.barName}>
                            <span>{col.name}</span>
                            {col.isDone && <span className={styles.doneBadge}>Hoàn thành</span>}
                          </span>
                          <span className={styles.barCount}>
                            {col.count} ({sharePercent}%)
                          </span>
                        </div>
                        <div className={styles.barTrack}>
                          <div
                            className={`${styles.barFill} ${col.isDone ? styles.barFillDone : ''}`}
                            style={{ width: `${widthPercent}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className={styles.chartSection} aria-labelledby="stats-by-assignee-heading">
              <div className={styles.sectionHeader}>
                <h3 id="stats-by-assignee-heading" className={styles.sectionTitle}>
                  Phân bố theo thành viên
                </h3>
                <div className={styles.legend} aria-label="Chú thích màu">
                  <span className={styles.legendItem}>
                    <span className={`${styles.legendDot} ${styles.segDone}`} aria-hidden="true" />
                    Hoàn thành
                  </span>
                  <span className={styles.legendItem}>
                    <span className={`${styles.legendDot} ${styles.segProgress}`} aria-hidden="true" />
                    Đang làm
                  </span>
                  <span className={styles.legendItem}>
                    <span className={`${styles.legendDot} ${styles.segOverdue}`} aria-hidden="true" />
                    Quá hạn
                  </span>
                </div>
              </div>

              {assignees.length === 0 ? (
                <p className={styles.muted}>Chưa có thành viên nào.</p>
              ) : (
                <>
                  {allUnassigned && (
                    <p className={styles.muted}>Tất cả công việc hiện chưa được giao cho thành viên nào.</p>
                  )}
                  <ul className={styles.assigneeList}>
                    {assignees.map((member) => {
                      const seg = assigneeSegments(member);
                      return (
                        <li key={member.userId} className={styles.assigneeRow}>
                          <div className={styles.assigneeHead}>
                            <div className={styles.assigneeIdentity}>
                              <Avatar name={member.name} id={member.userId} src={member.avatarUrl} size="sm" />
                              <span className={styles.assigneeName}>{member.name}</span>
                            </div>
                            <span className={styles.assigneeCounts}>
                              {member.total === 0 ? (
                                '0 công việc'
                              ) : (
                                <>
                                  {seg.done}/{member.total} xong
                                  {seg.overdue > 0 && (
                                    <span className={styles.overdueText}> · {seg.overdue} quá hạn</span>
                                  )}
                                </>
                              )}
                            </span>
                          </div>
                          {member.total > 0 && (
                            <div
                              className={styles.stackedTrack}
                              aria-label={`${member.name}: ${seg.done} hoàn thành, ${seg.inProgress} đang làm, ${seg.overdue} quá hạn`}
                            >
                              {seg.donePercent > 0 && (
                                <div className={styles.segDone} style={{ width: `${seg.donePercent}%` }} />
                              )}
                              {seg.inProgressPercent > 0 && (
                                <div className={styles.segProgress} style={{ width: `${seg.inProgressPercent}%` }} />
                              )}
                              {seg.overduePercent > 0 && (
                                <div className={styles.segOverdue} style={{ width: `${seg.overduePercent}%` }} />
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          </>
        )}
      </div>
    );
  }

  return (
    <Modal
      title={`Thống kê · ${projectName}`}
      size="lg"
      onClose={onClose}
      footer={
        <>
          {!isNotFound && (
            <Button
              variant="secondary"
              loading={refreshing}
              disabled={loading}
              onClick={handleRefresh}
            >
              Làm mới
            </Button>
          )}
          <Button onClick={onClose}>Đóng</Button>
        </>
      }
    >
      {body}
    </Modal>
  );
}
