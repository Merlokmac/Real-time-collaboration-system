// API thành viên dự án: /projects/:projectId/members.
// Danh sách dùng để chọn người phụ trách thẻ và hiển thị panel Thành viên; xóa / rời / chuyển quyền là thao tác của panel đó.
import type { ProjectMember } from '../types';
import { api } from './client';

/** Chủ dự án đứng đầu, sau đó theo thứ tự tham gia. */
export async function listMembers(projectId: string, options?: { signal?: AbortSignal }): Promise<ProjectMember[]> {
  const { items } = await api.get<{ items: ProjectMember[] }>(`/projects/${projectId}/members`, options);
  return items;
}

/**
 * Chủ dự án xóa một thành viên thường (server: 403 nếu mình không còn là chủ, 404 nếu người đó đã không còn trong dự án).
 * Thẻ đang giao cho người đó tự về "chưa giao" ở server.
 */
export function removeMember(projectId: string, userId: string): Promise<void> {
  return api.delete(`/projects/${projectId}/members/${userId}`);
}

/** Thành viên thường tự rời dự án (server: 403 nếu mình là chủ dự án, cần chuyển quyền trước). */
export function leaveProject(projectId: string): Promise<void> {
  return api.post(`/projects/${projectId}/members/leave`);
}

/** Chuyển quyền chủ dự án cho một thành viên khác; trả danh sách thành viên mới nhất. */
export async function transferOwnership(projectId: string, userId: string): Promise<ProjectMember[]> {
  const { items } = await api.post<{ items: ProjectMember[] }>(`/projects/${projectId}/members/transfer-ownership`, { userId });
  return items;
}
