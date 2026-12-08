/*
 * Khu bình luận của chi tiết thẻ: ô soạn, danh sách (mới nhất trước), "Xem thêm", các bản đang gửi.
 *
 * Quyền (chỉ để ẩn/hiện nút; server vẫn kiểm tra và trả 403 nếu sai):
 *   - Sửa: chỉ tác giả.
 *   - Xóa: tác giả hoặc chủ dự án (`isOwner`, truyền từ BoardPage).
 *
 * Bình luận đang gửi (bản tạm) hiện ở ĐẦU danh sách vì là mới nhất. Bản tạm lỗi có "Gửi lại" (giữ nguyên clientId)
 * và "Hủy" (chỉ bỏ bản tạm, không gọi API).
 *
 * Sau khi xóa xong, focus được đưa về tiêu đề khu bình luận: nút "Xóa" vừa biến mất nên không để focus rơi xuống body.
 *
 * @nhắc tên: nội dung hiển thị qua `CommentText` (tô nổi "@Tên" của thành viên hiện tại, dựng bằng phần tử React, không dùng
 * innerHTML nên chữ như <script> vẫn chỉ là văn bản). `members` null (chưa tải) thì hiện chữ thuần. Ô SỬA chưa có gợi ý.
 *
 * `onUnsavedChange(true)` khi còn thứ có thể mất nếu đóng chi tiết thẻ: ô soạn có chữ, đang sửa một bình luận, hoặc còn
 * bản tạm (đang gửi / gửi lỗi). TaskDetail giữ cờ này RIÊNG với bản nháp thẻ (`draft.dirty`) để hỏi lại trước khi đóng.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { getErrorMessage } from '../../api/client';
import type { Comment, ProjectMember } from '../../types';
import { useAuth } from '../../hooks/useAuth';
import { useTaskComments } from '../../hooks/useTaskComments';
import { useTaskCommentsRealtime } from '../../hooks/useTaskCommentsRealtime';
import { formatDateTime, formatRelativeTime } from '../../utils/format';
import { splitMentions } from '../../utils/mentions';
import { Avatar } from '../common/Avatar';
import { Button } from '../common/Button';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ErrorMessage } from '../common/ErrorMessage';
import { Spinner } from '../common/Spinner';
import { CommentComposer } from './CommentComposer';
import styles from './CommentList.module.css';

interface CommentListProps {
  projectId: string;
  taskId: string;
  /** Chủ dự án được xóa bình luận của người khác */
  isOwner: boolean;
  /** Tăng mỗi khi socket vừa vào xong phòng dự án (useBoardRealtime): tải lại trang đầu để bù sự kiện đã lỡ */
  roomJoinSeq: number;
  /** Có bình luận chưa gửi / đang sửa dở hay không */
  onUnsavedChange?: (unsaved: boolean) => void;
  /** Thành viên dự án để gợi ý/tô nổi @tên; null = chưa tải */
  members: ProjectMember[] | null;
  /** Server báo thẻ không còn (404 khi gửi bình luận) */
  onTaskGone?: () => void;
}

export function CommentList({ projectId, taskId, isOwner, roomJoinSeq, members, onUnsavedChange, onTaskGone }: CommentListProps) {
  const { user } = useAuth();
  const comments = useTaskComments(projectId, taskId, { onTaskGone });
  useTaskCommentsRealtime(
    taskId,
    {
      applyCreated: comments.applyCreated,
      applyUpdated: comments.applyUpdated,
      applyDeleted: comments.applyDeleted,
      reloadFirstPage: comments.reloadFirstPage,
    },
    roomJoinSeq,
  );
  const memberNames = useMemo(() => (members ? members.map((m) => m.user.name) : null), [members]);
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const [deleting, setDeleting] = useState<Comment | null>(null);
  const focusAfterDeleteRef = useRef(false);
  // Chạy sau khi hộp xác nhận đã đóng (Modal của nó trả focus về nút "Xóa" đã biến mất, nên phải đặt lại sau đó)
  useEffect(() => {
    if (!deleting && focusAfterDeleteRef.current) {
      focusAfterDeleteRef.current = false;
      headingRef.current?.focus();
    }
  }, [deleting]);

  const { items, pending, nextCursor, loading, loadError, loadingMore, loadMoreError } = comments;

  // ---------- Còn gì chưa lưu? ----------
  const [composerDirty, setComposerDirty] = useState(false);
  const [editingIds, setEditingIds] = useState<ReadonlySet<string>>(() => new Set());
  const handleEditingChange = useCallback((commentId: string, editing: boolean) => {
    setEditingIds((prev) => {
      if (prev.has(commentId) === editing) return prev;
      const next = new Set(prev);
      if (editing) next.add(commentId);
      else next.delete(commentId);
      return next;
    });
  }, []);
  const unsaved = composerDirty || editingIds.size > 0 || pending.length > 0;

  const onUnsavedChangeRef = useRef(onUnsavedChange);
  useEffect(() => {
    onUnsavedChangeRef.current = onUnsavedChange;
  });
  useEffect(() => {
    onUnsavedChangeRef.current?.(unsaved);
  }, [unsaved]);
  // Khu bình luận biến mất (thẻ bị xóa, đổi sang màn lỗi) thì không còn gì để mất: gỡ cờ để không hỏi nhầm khi đóng
  useEffect(() => () => onUnsavedChangeRef.current?.(false), []);

  const isEmpty = !loading && loadError === null && items.length === 0 && pending.length === 0;

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h3 id={headingId} ref={headingRef} tabIndex={-1} className={styles.title}>
        Bình luận ({items.length}
        {nextCursor ? '+' : ''})
      </h3>

      <CommentComposer members={members} onSend={comments.send} onDirtyChange={setComposerDirty} />

      {loading && items.length === 0 && pending.length === 0 && (
        <p className={styles.status} role="status">
          <Spinner size="sm" label="Đang tải bình luận" /> Đang tải bình luận…
        </p>
      )}

      {loadError !== null && !loading && (
        <div className={styles.status}>
          <ErrorMessage>Không tải được bình luận. {getErrorMessage(loadError)}</ErrorMessage>
          <Button variant="secondary" onClick={() => comments.reloadFirstPage()}>
            Thử lại
          </Button>
        </div>
      )}

      {isEmpty && <p className={styles.empty}>Chưa có bình luận nào. Hãy là người đầu tiên bình luận.</p>}

      {(pending.length > 0 || items.length > 0) && (
        <ul className={styles.list} aria-label="Danh sách bình luận">
          {pending.map((p) => (
            <li key={p.clientId} className={styles.item}>
              <Avatar name={user?.name ?? '?'} id={user?.id} src={user?.avatarUrl} size="sm" />
              <div className={styles.body}>
                <div className={styles.head}>
                  <span className={styles.author}>{user?.name ?? 'Bạn'}</span>
                  <span className={p.status === 'failed' ? styles.failed : styles.muted}>
                    {p.status === 'failed' ? 'Chưa gửi được' : 'Đang gửi…'}
                  </span>
                </div>
                <CommentText content={p.content} memberNames={memberNames} />
                {/* Lỗi không thử lại được (thẻ đã bị xóa, mất quyền): không có "Gửi lại", chỉ còn chữ để chép và nút Hủy */}
                {p.error && <ErrorMessage>{p.error}</ErrorMessage>}
                {p.status === 'failed' && (
                  <div className={styles.tools}>
                    {!p.error && (
                      <Button variant="secondary" className={styles.small} onClick={() => comments.retry(p.clientId)}>
                        Gửi lại
                      </Button>
                    )}
                    <Button variant="ghost" className={styles.small} onClick={() => comments.cancelPending(p.clientId)}>
                      Hủy
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}

          {items.map((comment) => {
            const isAuthor = comment.authorId === user?.id;
            return (
              <CommentItem
                key={comment.id}
                comment={comment}
                memberNames={memberNames}
                canEdit={isAuthor}
                canDelete={isAuthor || isOwner}
                onEdit={comments.edit}
                onRequestDelete={setDeleting}
                onEditingChange={handleEditingChange}
              />
            );
          })}
        </ul>
      )}

      {nextCursor !== null && (
        <div className={styles.more}>
          <Button variant="secondary" onClick={comments.loadMore} loading={loadingMore}>
            Xem thêm bình luận
          </Button>
          {loadMoreError !== null && (
            <ErrorMessage>Không tải thêm được bình luận. {getErrorMessage(loadMoreError)}</ErrorMessage>
          )}
        </div>
      )}

      {deleting && (
        <ConfirmDialog
          title="Xóa bình luận?"
          confirmLabel="Xóa"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            await comments.remove(deleting.id);
            focusAfterDeleteRef.current = true;
            setDeleting(null);
          }}
        >
          Xóa bình luận này? Không thể hoàn tác.
        </ConfirmDialog>
      )}
    </section>
  );
}

/** Nội dung bình luận; "@Tên" đúng tên thành viên được tô nổi. Giữ `white-space: pre-wrap` ở `.text` cho xuống dòng. */
function CommentText({ content, memberNames }: { content: string; memberNames: readonly string[] | null }) {
  const segments = useMemo(
    () => (memberNames ? splitMentions(content, memberNames) : [{ type: 'text' as const, value: content }]),
    [content, memberNames],
  );
  return (
    <p className={styles.text}>
      {segments.map((seg, i) =>
        seg.type === 'mention' ? (
          <span key={i} className={styles.mention}>
            {seg.value}
          </span>
        ) : (
          seg.value
        ),
      )}
    </p>
  );
}

interface CommentItemProps {
  comment: Comment;
  memberNames: readonly string[] | null;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: (commentId: string, content: string) => Promise<void>;
  onRequestDelete: (comment: Comment) => void;
  /** Báo khu bình luận biết bình luận này đang được sửa dở (để hỏi lại trước khi đóng hộp thẻ) */
  onEditingChange: (commentId: string, editing: boolean) => void;
}

function CommentItem({ comment, memberNames, canEdit, canDelete, onEdit, onRequestDelete, onEditingChange }: CommentItemProps) {
  const [editing, setEditing] = useState(false);

  // Cleanup chạy cả khi bình luận biến mất lúc đang sửa (người khác xóa) nên cờ không bị kẹt ở "đang sửa"
  useEffect(() => {
    if (!editing) return;
    onEditingChange(comment.id, true);
    return () => onEditingChange(comment.id, false);
  }, [editing, comment.id, onEditingChange]);

  return (
    <li className={styles.item}>
      <Avatar name={comment.author.name} id={comment.authorId} src={comment.author.avatarUrl} size="sm" />
      <div className={styles.body}>
        <div className={styles.head}>
          <span className={styles.author}>{comment.author.name}</span>
          <time dateTime={comment.createdAt} title={formatDateTime(comment.createdAt)} className={styles.muted}>
            {formatRelativeTime(comment.createdAt)}
          </time>
          {comment.editedAt && <span className={styles.muted}>(đã sửa)</span>}
        </div>

        {editing ? (
          <CommentEditor
            initial={comment.content}
            onSave={async (content) => {
              await onEdit(comment.id, content);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <CommentText content={comment.content} memberNames={memberNames} />
        )}

        {!editing && (canEdit || canDelete) && (
          <div className={styles.tools}>
            {canEdit && (
              <Button
                variant="ghost"
                className={styles.small}
                aria-label={`Sửa bình luận của ${comment.author.name}`}
                onClick={() => setEditing(true)}
              >
                Sửa
              </Button>
            )}
            {canDelete && (
              <Button
                variant="ghost"
                className={styles.small}
                aria-label={`Xóa bình luận của ${comment.author.name}`}
                onClick={() => onRequestDelete(comment)}
              >
                Xóa
              </Button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

interface CommentEditorProps {
  initial: string;
  onSave: (content: string) => Promise<void>;
  onCancel: () => void;
}

/**
 * Sửa tại chỗ. Enter lưu, Shift+Enter xuống dòng, Esc hủy (chỉ hủy sửa, không đóng hộp thẻ: stopPropagation).
 * Lỗi (kể cả 403) hiện ngay dưới ô và giữ nội dung đang sửa.
 */
function CommentEditor({ initial, onSave, onCancel }: CommentEditorProps) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  async function save() {
    if (savingRef.current) return;
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      setError('Bình luận không được để trống.');
      return;
    }
    // Không đổi gì thì chỉ đóng, không gọi API
    if (trimmed === initial.trim()) {
      onCancel();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await onSave(trimmed);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      void save();
    }
  }

  // Esc đặt ở khung bao để cũng hoạt động khi focus đang ở nút Lưu/Hủy, không chỉ trong ô nhập
  function handleEditorKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCancel();
    }
  }

  return (
    <div className={styles.editor} onKeyDown={handleEditorKeyDown}>
      <textarea
        className={styles.input}
        rows={2}
        maxLength={2000}
        value={draft}
        aria-label="Sửa nội dung bình luận"
        disabled={saving}
        autoFocus
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
      />
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <div className={styles.tools}>
        <Button className={styles.small} onClick={() => void save()} loading={saving}>
          Lưu
        </Button>
        <Button variant="ghost" className={styles.small} onClick={onCancel} disabled={saving}>
          Hủy
        </Button>
      </div>
    </div>
  );
}
