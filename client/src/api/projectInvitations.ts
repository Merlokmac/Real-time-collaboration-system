// API lời mời do CHỦ DỰ ÁN quản lý: /projects/:projectId/invitations (chỉ OWNER; MEMBER nhận 403).
// Tách riêng khỏi api/invitations.ts (lời mời gửi cho mình + gửi lời mời); ở đây chỉ mượn kiểu Invitation.
import { api } from './client';
import type { Invitation } from './invitations';

/** Lời mời đang chờ (status PENDING và chưa hết hạn), mới nhất trước. */
export async function listProjectInvitations(projectId: string, options?: { signal?: AbortSignal }): Promise<Invitation[]> {
  const { items } = await api.get<{ items: Invitation[] }>(`/projects/${projectId}/invitations`, options);
  return items;
}

/** Hủy một lời mời đang chờ. 404 nghĩa là lời mời không còn ở trạng thái chờ (đã được trả lời, đã hủy). */
export function cancelProjectInvitation(projectId: string, invitationId: string): Promise<void> {
  return api.delete(`/projects/${projectId}/invitations/${invitationId}`);
}
