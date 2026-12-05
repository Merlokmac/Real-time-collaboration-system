// API checklist (việc cần làm) của một thẻ: /projects/:projectId/tasks/:taskId/checklist.
import type { ChecklistItem, ChecklistSummary } from '../types';
import { api } from './client';

const base = (projectId: string, taskId: string) => `/projects/${projectId}/tasks/${taskId}/checklist`;

export interface ChecklistItemMutationResult extends ChecklistSummary {
  item: ChecklistItem;
}

export interface UpdateChecklistItemInput {
  content?: string;
  isDone?: boolean;
}

export function getChecklist(
  projectId: string,
  taskId: string,
  options?: { signal?: AbortSignal },
): Promise<ChecklistSummary> {
  return api.get<ChecklistSummary>(base(projectId, taskId), { signal: options?.signal });
}

/** Tạo mục mới (1–200 ký tự, tối đa 50 mục/thẻ). Không có `clientId` nên UI phải chặn double-submit. */
export function addChecklistItem(
  projectId: string,
  taskId: string,
  content: string,
): Promise<ChecklistItemMutationResult> {
  return api.post<ChecklistItemMutationResult>(base(projectId, taskId), { content });
}

/** Sửa nội dung hoặc tick/bỏ tick một mục (404 có thể là mất thẻ hoặc mất riêng mục). */
export function updateChecklistItem(
  projectId: string,
  taskId: string,
  itemId: string,
  input: UpdateChecklistItemInput,
): Promise<ChecklistItemMutationResult> {
  return api.patch<ChecklistItemMutationResult>(`${base(projectId, taskId)}/${itemId}`, input);
}

/** Đổi vị trí mục sang chỉ số đích `toIndex` (0..length-1, tính sau khi bỏ mục khỏi mảng). */
export function moveChecklistItem(
  projectId: string,
  taskId: string,
  itemId: string,
  toIndex: number,
): Promise<ChecklistSummary> {
  return api.post<ChecklistSummary>(`${base(projectId, taskId)}/${itemId}/move`, { toIndex });
}

/** Xóa một mục (server trả 200 `{ items, total, done }`, KHÔNG phải 204). */
export function deleteChecklistItem(
  projectId: string,
  taskId: string,
  itemId: string,
): Promise<ChecklistSummary> {
  return api.delete<ChecklistSummary>(`${base(projectId, taskId)}/${itemId}`);
}
