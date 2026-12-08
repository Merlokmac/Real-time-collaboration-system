/*
 * Hàm thuần cho danh sách thành viên và lời mời đang chờ của MỘT dự án (state của useProjectMembers).
 *
 * Dữ liệu đến từ hai nguồn: phản hồi API (tải danh sách, chuyển quyền) và sự kiện socket `member:*`. Hai nguồn có thể
 * về theo thứ tự bất kỳ, và server phát cho cả người thao tác, nên mọi hàm dưới đây idempotent (áp lại không sai) và
 * trả về NGUYÊN mảng đầu vào khi không có gì đổi (React không render lại vô ích).
 */
import type { Invitation } from '../api/invitations';
import type { ProjectMember, ProjectRole, User } from '../types';

/** Chủ dự án đứng đầu, sau đó theo thứ tự tham gia (joinedAt tăng dần). Trả về bản sao đã sắp xếp. */
export function sortMembers(items: readonly ProjectMember[]): ProjectMember[] {
  return [...items].sort((a, b) => {
    if (a.role !== b.role) return a.role === 'OWNER' ? -1 : 1;
    const diff = Date.parse(a.joinedAt) - Date.parse(b.joinedAt);
    if (diff !== 0) return diff;
    // Trùng thời điểm (hiếm): so userId để thứ tự ổn định giữa các lần render
    return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
  });
}

/**
 * Gộp hai danh sách theo `userId`. Khi trùng người thì bản trong `base` thắng.
 * Dùng khi một danh sách tải từ server (`base`, có joinedAt thật) gặp những người vừa vào qua sự kiện realtime
 * trong lúc request còn đang bay (`extra`): ảnh chụp của server có thể cũ hơn sự kiện, ghi đè thô sẽ làm mất họ.
 */
export function mergeMembers(base: readonly ProjectMember[], extra: readonly ProjectMember[]): ProjectMember[] {
  const known = new Set(base.map((m) => m.userId));
  const fresh = extra.filter((m) => !known.has(m.userId));
  return sortMembers(fresh.length === 0 ? base : [...base, ...fresh]);
}

/** Payload sự kiện `member:joined` (server: invitations.service.ts respond()). */
export interface MemberJoinedInput {
  user: User;
  role: ProjectRole;
  /** Server KHÔNG gửi trường này trong member:joined */
  joinedAt?: string;
}

/**
 * Thêm người vừa vào dự án (sự kiện `member:joined`). Idempotent theo `userId`: đã có thì giữ nguyên bản đang có
 * (đã mang joinedAt thật từ lần tải danh sách).
 *
 * Payload `member:joined` của server không có `joinedAt`, nên gán TẠM thời điểm nhận sự kiện: người mới đứng cuối
 * nhóm thành viên thường, đúng thứ tự với server. Thời điểm thật được đồng bộ lại ở lần tải danh sách kế tiếp.
 */
export function applyMemberJoined(items: ProjectMember[], input: MemberJoinedInput): ProjectMember[] {
  if (items.some((m) => m.userId === input.user.id)) return items;
  const member: ProjectMember = {
    userId: input.user.id,
    role: input.role,
    joinedAt: input.joinedAt ?? new Date().toISOString(),
    user: input.user,
  };
  return mergeMembers(items, [member]);
}

/** Bỏ một thành viên (sự kiện `member:removed`, hoặc 404 khi xóa vì người đó đã không còn trong dự án). */
export function applyMemberRemoved(items: ProjectMember[], userId: string): ProjectMember[] {
  if (!items.some((m) => m.userId === userId)) return items;
  return items.filter((m) => m.userId !== userId);
}

/** Đổi vai trò (sự kiện `member:role_changed`, mang các dòng đổi). Sắp xếp lại vì chủ dự án đứng đầu. */
export function applyMemberRoleChanged(items: ProjectMember[], changes: readonly { userId: string; role: ProjectRole }[]): ProjectMember[] {
  let changed = false;
  const next = items.map((m) => {
    const change = changes.find((c) => c.userId === m.userId);
    if (!change || change.role === m.role) return m;
    changed = true;
    return { ...m, role: change.role };
  });
  return changed ? sortMembers(next) : items;
}

// ---------- Lời mời đang chờ ----------

/**
 * Bỏ lời mời đang chờ của người vừa vào dự án. Gọi trong handler `member:joined`: người được mời chấp nhận thì lời mời
 * biến mất ngay khỏi mục "Đang chờ", không cần chủ dự án mở lại tab.
 */
export function removeInvitationByInvitee(items: Invitation[], inviteeId: string): Invitation[] {
  if (!items.some((inv) => inv.inviteeId === inviteeId)) return items;
  return items.filter((inv) => inv.inviteeId !== inviteeId);
}

/** Lời mời còn hạn tại thời điểm `now` (ms). Lọc lúc hiển thị: lời mời hết hạn không có sự kiện nào báo cho chủ dự án. */
export function filterActiveInvitations(items: Invitation[], now: number): Invitation[] {
  const active = items.filter((inv) => Date.parse(inv.expiresAt) > now);
  return active.length === items.length ? items : active;
}

/**
 * Áp danh sách lời mời server vừa trả về: bỏ những lời mời mình vừa hủy cục bộ (`canceledIds`). Response của một
 * request đã bay từ trước lúc hủy có thể vẫn còn lời mời đó, nếu không lọc nó sẽ "sống lại" trên màn hình.
 */
export function mergeInvitations(incoming: Invitation[], canceledIds: ReadonlySet<string>): Invitation[] {
  if (canceledIds.size === 0) return incoming;
  const kept = incoming.filter((inv) => !canceledIds.has(inv.id));
  return kept.length === incoming.length ? incoming : kept;
}
