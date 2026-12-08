/*
 * Hàm thuần tính toán tỷ lệ & phân đoạn cho ProjectStatsModal (CSS thuần, không dùng thư viện biểu đồ).
 * Guard toàn bộ phép chia cho 0 (`total === 0`, `byColumn = []`, `member.total === 0`) để không bao giờ ra NaN/Infinity.
 */
import type { ProjectStatsAssignee, ProjectStatsColumn } from '../types';

export interface AssigneeSegments {
  done: number;
  overdue: number;
  inProgress: number;
  donePercent: number;
  overduePercent: number;
  inProgressPercent: number;
}

/** Số thẻ lớn nhất trong một cột (trả 0 khi chưa có cột nào, tránh Math.max(...[]) = -Infinity). */
export function maxColumnCount(byColumn: ProjectStatsColumn[]): number {
  return Math.max(0, ...byColumn.map((c) => Math.max(0, c.count)));
}

/** Chiều dài thanh cột tương đối so với cột nhiều thẻ nhất (0..100). */
export function columnBarPercent(count: number, maxCount: number): number {
  if (maxCount <= 0 || count <= 0) return 0;
  return Math.min(100, Math.round((count / maxCount) * 100));
}

/** Tỷ trọng của một cột trên tổng số thẻ dự án (0..100). */
export function columnSharePercent(count: number, total: number): number {
  if (total <= 0 || count <= 0) return 0;
  return Math.min(100, Math.round((count / total) * 100));
}

/**
 * Chia số thẻ của một thành viên thành 3 đoạn rời nhau: Hoàn thành / Đang làm / Quá hạn.
 * Server đảm bảo thẻ trong cột isDone không bao giờ tính vào overdue; tổng 3 phần trăm luôn <= 100%
 * (và đúng 100% khi total > 0, không bị tràn thanh do làm tròn Math.round).
 */
export function assigneeSegments(
  member: Pick<ProjectStatsAssignee, 'total' | 'done' | 'overdue'>,
): AssigneeSegments {
  if (member.total <= 0) {
    return { done: 0, overdue: 0, inProgress: 0, donePercent: 0, overduePercent: 0, inProgressPercent: 0 };
  }
  const done = Math.min(member.total, Math.max(0, member.done));
  const overdue = Math.min(member.total - done, Math.max(0, member.overdue));
  const inProgress = Math.max(0, member.total - done - overdue);

  const donePercent = Math.round((done / member.total) * 100);
  const overduePercent = Math.min(100 - donePercent, Math.round((overdue / member.total) * 100));
  const inProgressPercent = Math.max(0, 100 - donePercent - overduePercent);

  return { done, overdue, inProgress, donePercent, overduePercent, inProgressPercent };
}

/** Sắp thành viên giảm dần theo tổng số thẻ được giao; hòa thì giữ nguyên thứ tự `joinedAt` của server. */
export function sortAssigneesForDisplay(byAssignee: ProjectStatsAssignee[]): ProjectStatsAssignee[] {
  return byAssignee
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => (b.item.total !== a.item.total ? b.item.total - a.item.total : a.idx - b.idx))
    .map((entry) => entry.item);
}
