// API thống kê toàn dự án: GET /projects/:projectId/stats (mọi thành viên OWNER/MEMBER đều xem được).
import type { ProjectStats } from '../types';
import { api } from './client';

export async function getProjectStats(
  projectId: string,
  options?: { signal?: AbortSignal },
): Promise<ProjectStats> {
  const { stats } = await api.get<{ stats: ProjectStats }>(`/projects/${projectId}/stats`, {
    signal: options?.signal,
  });
  return stats;
}
