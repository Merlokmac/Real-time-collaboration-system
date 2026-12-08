/*
 * Panel Thành viên trong khung phụ bên phải của trang bảng: danh sách thành viên, thao tác quản lý và lời mời đang chờ.
 *
 * Dữ liệu và thao tác nằm trong useProjectMembers; panel này chỉ hiển thị.
 *
 * Quyền (chỉ để ẩn/hiện nút; server vẫn kiểm tra và trả 403):
 *   - Chủ dự án (OWNER): "Mời thành viên", "Chuyển quyền chủ" và "Xóa" trên dòng của thành viên thường, khu "Lời mời
 *     đang chờ" (có "Hủy"). Chủ dự án không rời được dự án, nên chỉ có ghi chú nhắc chuyển quyền trước.
 *   - Thành viên thường (MEMBER): chỉ có "Rời dự án"; không thấy điều khiển quản trị và không gọi API lời mời.
 *
 * Hộp xác nhận (`confirm`) đặt ở CẤP PANEL, không nằm trong nhánh `{isOwner && ...}`: khi mình đột ngột mất quyền chủ
 * (member:role_changed về trước phản hồi chuyển quyền) thì nhánh đó biến mất và nếu hộp nằm trong đó sẽ bị unmount
 * giữa chừng, bỏ dở cả kết quả của thao tác đang chạy. Thay vào đó panel đóng các hộp dành cho chủ dự án khi isOwner
 * đổi, và hộp của một dòng cũng tự đóng khi dòng đó biến mất khỏi danh sách (người đó vừa rời, bị xóa...).
 */
import { useEffect, useId, useState } from 'react';
import { useProjectMembers } from '../../hooks/useProjectMembers';
import type { ProjectRole } from '../../types';
import { formatDate } from '../../utils/format';
import { Avatar } from '../common/Avatar';
import { Button } from '../common/Button';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ErrorMessage } from '../common/ErrorMessage';
import { Spinner } from '../common/Spinner';
import { getErrorMessage } from '../../api/client';
import styles from './MembersPanel.module.css';

interface MembersPanelProps {
  projectId: string;
  currentUserId?: string;
  isOwner: boolean;
  /** Tab Thành viên đang hiện (khung phụ mở và đang chọn tab này) */
  active: boolean;
  /** Tăng mỗi khi socket vừa vào xong phòng dự án */
  roomJoinSeq: number;
  /** Mở hộp thoại mời thành viên (nằm ở trang bảng) */
  onInvite: () => void;
  /** Vai trò của mình vừa đổi (chuyển quyền, hoặc phát hiện qua lỗi 403) */
  onSelfRoleChanged: (role: ProjectRole) => void;
  /** Đã rời dự án */
  onLeft: () => void;
}

/** Hộp xác nhận đang mở. Chỉ giữ id: tên và email luôn lấy từ danh sách mới nhất. */
type Confirm =
  | { kind: 'remove'; userId: string }
  | { kind: 'transfer'; userId: string }
  | { kind: 'cancel'; invitationId: string }
  | { kind: 'leave' };

const ROLE_LABEL: Record<ProjectRole, string> = { OWNER: 'Chủ dự án', MEMBER: 'Thành viên' };
const NOTICE_MS = 6000;

export function MembersPanel({ projectId, currentUserId, isOwner, active, roomJoinSeq, onInvite, onSelfRoleChanged, onLeft }: MembersPanelProps) {
  const data = useProjectMembers({ projectId, currentUserId, isOwner, active, roomJoinSeq, onSelfRoleChanged, onLeft });
  const { members, invitations, busyIds, notice, clearNotice } = data;
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const headingId = useId();

  // Thông báo ngắn (403 / 404) tự ẩn sau vài giây
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(clearNotice, NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, clearNotice]);

  // Hộp xác nhận chỉ còn đúng khi: chủ dự án → các hộp quản trị; thành viên thường → hộp rời dự án; và dòng được chọn
  // còn trong danh sách. Sai một trong hai thì đóng. (Đổi state ngay lúc render là cách React khuyến nghị cho state
  // dẫn xuất từ props, cùng cách dùng ở BoardPage.)
  const targetMember = confirm && (confirm.kind === 'remove' || confirm.kind === 'transfer') ? members?.find((m) => m.userId === confirm.userId) : undefined;
  const targetInvitation = confirm?.kind === 'cancel' ? invitations.find((inv) => inv.id === confirm.invitationId) : undefined;
  if (confirm) {
    const roleOk = confirm.kind === 'leave' ? !isOwner : isOwner;
    const targetOk =
      confirm.kind === 'leave' ||
      (confirm.kind === 'cancel' ? targetInvitation !== undefined : targetMember !== undefined);
    // Danh sách thành viên chưa tải xong thì chưa kết luận được "dòng đã biến mất"
    const unknownYet = (confirm.kind === 'remove' || confirm.kind === 'transfer') && members === null;
    if (!roleOk || (!targetOk && !unknownYet)) setConfirm(null);
  }

  const me = members?.find((m) => m.userId === currentUserId);
  const memberCount = members?.length ?? 0;

  return (
    <section className={styles.panel} aria-labelledby={headingId}>
      <div className={styles.header}>
        <h2 id={headingId} className={styles.title}>
          Thành viên{members ? ` (${memberCount})` : ''}
        </h2>
        {isOwner && (
          <Button variant="secondary" className={styles.small} onClick={onInvite}>
            Mời thành viên
          </Button>
        )}
      </div>

      {notice && (
        <p className={styles.notice} role="status">
          <span>{notice}</span>
          <button type="button" className={styles.noticeClose} onClick={clearNotice} aria-label="Đóng thông báo">
            ×
          </button>
        </p>
      )}

      {data.membersLoading && (
        <p className={styles.status} role="status">
          <Spinner size="sm" label="Đang tải thành viên" /> Đang tải thành viên…
        </p>
      )}

      {data.membersError !== null && (
        <div className={styles.status}>
          <ErrorMessage>Không tải được danh sách thành viên. {getErrorMessage(data.membersError)}</ErrorMessage>
          <Button variant="secondary" className={styles.small} onClick={data.reloadMembers}>
            Thử lại
          </Button>
        </div>
      )}

      {members && members.length === 0 && (
        <div className={styles.empty}>
          <p>Dự án chưa có thành viên nào.</p>
          {isOwner && (
            <Button variant="secondary" className={styles.small} onClick={onInvite}>
              Mời thành viên
            </Button>
          )}
        </div>
      )}

      {members && members.length > 0 && (
        <ul className={styles.list} aria-label="Danh sách thành viên">
          {members.map((m) => {
            const isMe = m.userId === currentUserId;
            const busy = busyIds.has(m.userId);
            // Chủ dự án thao tác trên thành viên thường khác; server từ chối xóa/chuyển quyền cho chính chủ dự án
            const canManage = isOwner && m.role === 'MEMBER' && !isMe;
            return (
              <li key={m.userId} className={styles.item}>
                <Avatar name={m.user.name} id={m.userId} src={m.user.avatarUrl} size="md" />
                <div className={styles.info}>
                  <div className={styles.nameRow}>
                    <span className={styles.name}>{m.user.name}</span>
                    {isMe && <span className={styles.me}>(Bạn)</span>}
                    <span className={`${styles.role} ${m.role === 'OWNER' ? styles.owner : ''}`}>{ROLE_LABEL[m.role]}</span>
                  </div>
                  <span className={styles.email}>{m.user.email}</span>
                  <span className={styles.meta}>Tham gia {formatDate(m.joinedAt)}</span>
                  {canManage && (
                    <div className={styles.tools}>
                      <Button
                        variant="ghost"
                        className={styles.small}
                        disabled={busy}
                        aria-label={`Chuyển quyền chủ dự án cho ${m.user.name}`}
                        onClick={() => setConfirm({ kind: 'transfer', userId: m.userId })}
                      >
                        Chuyển quyền chủ
                      </Button>
                      <Button
                        variant="ghost"
                        className={`${styles.small} ${styles.danger}`}
                        disabled={busy}
                        aria-label={`Xóa ${m.user.name} khỏi dự án`}
                        onClick={() => setConfirm({ kind: 'remove', userId: m.userId })}
                      >
                        Xóa
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Chủ dự án không rời được (server trả 403): nhắc chuyển quyền trước */}
      {isOwner && me && <p className={styles.hint}>Chuyển quyền chủ trước khi rời dự án.</p>}
      {!isOwner && me && (
        <div className={styles.leave}>
          <Button variant="secondary" className={styles.small} loading={busyIds.has('leave')} onClick={() => setConfirm({ kind: 'leave' })}>
            Rời dự án
          </Button>
        </div>
      )}

      {isOwner && (
        <section className={styles.invitations} aria-label="Lời mời đang chờ">
          <h3 className={styles.subtitle}>
            Lời mời đang chờ{!data.invitationsLoading && data.invitationsError === null ? ` (${invitations.length})` : ''}
          </h3>

          {data.invitationsLoading && (
            <p className={styles.status} role="status">
              <Spinner size="sm" label="Đang tải lời mời" /> Đang tải lời mời…
            </p>
          )}

          {data.invitationsError !== null && (
            <div className={styles.status}>
              <ErrorMessage>Không tải được lời mời. {getErrorMessage(data.invitationsError)}</ErrorMessage>
              <Button variant="secondary" className={styles.small} onClick={data.reloadInvitations}>
                Thử lại
              </Button>
            </div>
          )}

          {!data.invitationsLoading && data.invitationsError === null && invitations.length === 0 && (
            <p className={styles.hint}>Chưa có lời mời nào đang chờ.</p>
          )}

          {invitations.length > 0 && (
            <ul className={styles.list} aria-label="Danh sách lời mời đang chờ">
              {invitations.map((inv) => (
                <li key={inv.id} className={styles.item}>
                  <Avatar name={inv.invitee.name} id={inv.inviteeId} src={inv.invitee.avatarUrl} size="md" />
                  <div className={styles.info}>
                    <span className={styles.name}>{inv.invitee.name}</span>
                    <span className={styles.email}>{inv.invitee.email}</span>
                    <span className={styles.meta}>Hết hạn {formatDate(inv.expiresAt)}</span>
                    <div className={styles.tools}>
                      <Button
                        variant="ghost"
                        className={`${styles.small} ${styles.danger}`}
                        disabled={busyIds.has(inv.id)}
                        aria-label={`Hủy lời mời gửi ${inv.invitee.name}`}
                        onClick={() => setConfirm({ kind: 'cancel', invitationId: inv.id })}
                      >
                        Hủy
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {confirm?.kind === 'remove' && targetMember && (
        <ConfirmDialog
          title="Xóa thành viên?"
          confirmLabel="Xóa"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            await data.removeMemberById(targetMember.userId);
            setConfirm(null);
          }}
        >
          Xóa <strong>{targetMember.user.name}</strong> khỏi dự án? Các thẻ đang giao cho họ sẽ về trạng thái chưa giao.
        </ConfirmDialog>
      )}

      {confirm?.kind === 'transfer' && targetMember && (
        <ConfirmDialog
          title="Chuyển quyền chủ dự án?"
          confirmLabel="Chuyển quyền"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            await data.transferTo(targetMember.userId);
            setConfirm(null);
          }}
        >
          <strong>{targetMember.user.name}</strong> sẽ trở thành chủ dự án, còn bạn trở thành thành viên thường và không thể tự lấy lại quyền.
        </ConfirmDialog>
      )}

      {confirm?.kind === 'cancel' && targetInvitation && (
        <ConfirmDialog
          title="Hủy lời mời?"
          confirmLabel="Hủy lời mời"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            await data.cancelInvitationById(targetInvitation.id);
            setConfirm(null);
          }}
        >
          Lời mời gửi tới <strong>{targetInvitation.invitee.email}</strong> sẽ bị hủy.
        </ConfirmDialog>
      )}

      {confirm?.kind === 'leave' && (
        <ConfirmDialog
          title="Rời dự án?"
          confirmLabel="Rời dự án"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            await data.leave();
            setConfirm(null);
          }}
        >
          Bạn sẽ không còn xem được dự án này, và các thẻ đang giao cho bạn sẽ về trạng thái chưa giao.
        </ConfirmDialog>
      )}
    </section>
  );
}
