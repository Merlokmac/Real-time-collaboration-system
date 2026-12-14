/*
 * Nút chuông và hộp thả xuống hiển thị thông báo của người dùng hiện tại trên Header.
 *
 * - Khi đóng: chỉ giữ badge số chưa đọc (từ GET /notifications/unread-count + sự kiện `notification:created`).
 * - Khi mở: tải trang đầu, lọc Tất cả / Chưa đọc, đánh dấu đã đọc từng mục hoặc tất cả, xóa từng mục, "Xem thêm".
 * - Bấm vào một thông báo: đóng hộp, đánh dấu đã đọc (nếu chưa đọc) và điều hướng tới thẻ/dự án tương ứng.
 *   Bấm ra ngoài hoặc nhấn Esc thì đóng và trả focus về nút chuông.
 * - Nút thao tác phụ (✓ / ×) đặt ngang hàng với nút nội dung chính để không lồng <button> trong <button>.
 */
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { getErrorMessage } from '../../api/client';
import { useNotifications } from '../../hooks/useNotifications';
import type { NotificationItem } from '../../types';
import { formatDateTime, formatRelativeTime } from '../../utils/format';
import { formatNotification } from '../../utils/formatNotification';
import type { NotificationFilter } from '../../utils/notificationState';
import { Avatar } from '../common/Avatar';
import { Button } from '../common/Button';
import { ErrorMessage } from '../common/ErrorMessage';
import { Spinner } from '../common/Spinner';
import styles from './NotificationBell.module.css';

interface NotificationBellProps {
  open: boolean;
  onOpenChange: (next: boolean) => void;
}

const FILTER_TABS: { value: NotificationFilter; label: string }[] = [
  { value: 'all', label: 'Tất cả' },
  { value: 'unread', label: 'Chưa đọc' },
];

export function NotificationBell({ open, onOpenChange }: NotificationBellProps) {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogId = useId();
  const tabRefs = useRef<Record<NotificationFilter, HTMLButtonElement | null>>({
    all: null,
    unread: null,
  });

  const {
    items,
    unreadCount,
    filter,
    setFilter,
    nextCursor,
    loading,
    error,
    loadingMore,
    loadMoreError,
    actionError,
    clearActionError,
    busyIds,
    markingAll,
    reload,
    loadMore,
    markRead,
    markAllRead,
    remove,
  } = useNotifications({ open });

  // Đóng khi bấm ra ngoài hoặc nhấn Esc (trả focus về nút chuông khi đóng bằng Esc)
  useEffect(() => {
    if (!open) return;

    function handlePointerDown(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) {
        onOpenChange(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent | globalThis.KeyboardEvent) {
      if (e.key === 'Escape') {
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onOpenChange]);

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, current: NotificationFilter) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next: NotificationFilter = current === 'all' ? 'unread' : 'all';
    setFilter(next);
    tabRefs.current[next]?.focus();
  }

  function handleItemOpen(item: NotificationItem, targetUrl: string) {
    onOpenChange(false);
    if (item.readAt === null) {
      void markRead(item.id);
    }
    navigate(targetUrl);
  }

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);
  const triggerLabel = unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo';

  return (
    <div ref={containerRef} className={styles.wrapper}>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.trigger} ${open ? styles.triggerOpen : ''}`}
        onClick={() => onOpenChange(!open)}
        aria-label={triggerLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? dialogId : undefined}
        title={triggerLabel}
      >
        <svg className={styles.bellIcon} viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0m6 0H9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {unreadCount > 0 && (
          <span className={styles.badge} aria-hidden="true">
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <div id={dialogId} role="dialog" aria-label="Thông báo" className={styles.popover}>
          <div className={styles.header}>
            <div className={styles.titleRow}>
              <h2 className={styles.title}>Thông báo</h2>
              {unreadCount > 0 && <span className={styles.unreadPill}>{unreadCount} mới</span>}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                className={styles.markAllBtn}
                onClick={() => void markAllRead()}
                disabled={markingAll}
              >
                {markingAll ? 'Đang cập nhật…' : 'Đọc tất cả'}
              </button>
            )}
          </div>

          <div className={styles.tabs} role="tablist" aria-label="Lọc thông báo">
            {FILTER_TABS.map((tab) => {
              const selected = filter === tab.value;
              return (
                <button
                  key={tab.value}
                  ref={(el) => {
                    tabRefs.current[tab.value] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  className={`${styles.tab} ${selected ? styles.tabActive : ''}`}
                  onClick={() => setFilter(tab.value)}
                  onKeyDown={(e) => handleTabKeyDown(e, tab.value)}
                >
                  {tab.label}
                  {tab.value === 'unread' && unreadCount > 0 ? ` (${badgeText})` : ''}
                </button>
              );
            })}
          </div>

          {actionError && (
            <div className={styles.actionError} role="alert">
              <span>{actionError}</span>
              <button
                type="button"
                className={styles.dismissError}
                onClick={clearActionError}
                aria-label="Đóng thông báo lỗi"
              >
                ×
              </button>
            </div>
          )}

          <div className={styles.body}>
            {loading ? (
              <div className={styles.centerState}>
                <Spinner label="Đang tải thông báo…" />
              </div>
            ) : error ? (
              <div className={styles.centerState}>
                <ErrorMessage>{getErrorMessage(error)}</ErrorMessage>
                <Button variant="secondary" onClick={reload}>
                  Thử lại
                </Button>
              </div>
            ) : items.length === 0 ? (
              <p className={styles.empty}>
                {filter === 'unread' ? 'Bạn đã đọc hết thông báo.' : 'Chưa có thông báo nào.'}
              </p>
            ) : (
              <>
                <ul className={styles.list}>
                  {items.map((item) => {
                    const formatted = formatNotification(item);
                    const unread = item.readAt === null;
                    const busy = busyIds.has(item.id);
                    return (
                      <li key={item.id} className={`${styles.item} ${unread ? styles.itemUnread : ''}`}>
                        <button
                          type="button"
                          className={styles.itemMain}
                          onClick={() => handleItemOpen(item, formatted.targetUrl)}
                        >
                          <div className={styles.avatarWrap}>
                            <Avatar
                              name={item.actor.name}
                              id={item.actor.id}
                              src={item.actor.avatarUrl}
                              size="sm"
                            />
                            {unread && <span className={styles.unreadDot} aria-label="Chưa đọc" />}
                          </div>

                          <div className={styles.content}>
                            <p className={styles.message}>
                              <strong>{formatted.actorName}</strong> {formatted.actionText}{' '}
                              <strong>{formatted.subject}</strong>
                            </p>
                            {formatted.preview && <p className={styles.preview}>“{formatted.preview}”</p>}
                            <div className={styles.meta}>
                              {formatted.hasTask && <span className={styles.project}>{formatted.projectName}</span>}
                              {formatted.hasTask && <span aria-hidden="true">·</span>}
                              <time dateTime={item.createdAt} title={formatDateTime(item.createdAt)}>
                                {formatRelativeTime(item.createdAt)}
                              </time>
                            </div>
                          </div>
                        </button>

                        <div className={styles.itemActions}>
                          {unread && (
                            <button
                              type="button"
                              className={styles.iconAction}
                              onClick={() => void markRead(item.id)}
                              disabled={busy}
                              aria-label="Đánh dấu đã đọc"
                              title="Đánh dấu đã đọc"
                            >
                              ✓
                            </button>
                          )}
                          <button
                            type="button"
                            className={`${styles.iconAction} ${styles.deleteAction}`}
                            onClick={() => void remove(item.id)}
                            disabled={busy}
                            aria-label="Xóa thông báo"
                            title="Xóa thông báo"
                          >
                            ×
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {loadMoreError ? (
                  <div className={styles.loadMoreFooter}>
                    <p className={styles.loadMoreError}>{getErrorMessage(loadMoreError)}</p>
                    <Button variant="secondary" onClick={loadMore}>
                      Thử lại
                    </Button>
                  </div>
                ) : nextCursor !== null ? (
                  <div className={styles.loadMoreFooter}>
                    <Button variant="secondary" fullWidth loading={loadingMore} onClick={loadMore}>
                      Xem thêm
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
