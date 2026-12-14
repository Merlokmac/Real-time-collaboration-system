/*
 * Chế độ xem hiện tại của trang bảng (Bảng | Danh sách | Lịch) và cách sắp xếp của Danh sách, đọc/ghi trên URL.
 * Hàm đọc/ghi thuần nằm ở utils/boardView.ts; hook này chỉ nối chúng với `updateParams` của BoardPage
 * (nơi DUY NHẤT ghi URL) và xử lý quy tắc đổi dự án.
 *
 * Quy tắc khi sang DỰ ÁN KHÁC (đã chốt): luôn về view "Bảng" và bỏ sort/month. BoardPage được dùng lại khi đổi
 * `:projectId` (không unmount) nên query cũ có thể còn trên URL; cách sắp xếp hay tháng của dự án này không có
 * nghĩa ở dự án kia. Trong lúc URL chưa kịp dọn, `view` đã được coi là "board" ngay để không nháy sai view.
 */
import { useCallback, useEffect, useState } from 'react';
import { parseMonth, writeMonth } from '../utils/calendar';
import { hasViewParams, parseSort, parseView, resetViewParams, writeSort, writeView, type BoardView } from '../utils/boardView';
import type { SortState } from '../utils/taskSort';

export function useBoardView(
  projectId: string,
  searchParams: URLSearchParams,
  updateParams: (mutate: (params: URLSearchParams) => void) => void,
) {
  // Dự án mà các tham số view trên URL đang thuộc về. Khác `projectId` nghĩa là vừa đổi dự án, URL còn dấu vết cũ.
  const [ownerProjectId, setOwnerProjectId] = useState(projectId);
  const urlIsStale = ownerProjectId !== projectId;
  const hasStaleParams = urlIsStale && hasViewParams(searchParams);

  // Đổi state ngay lúc render (cách React khuyến nghị cho state dẫn xuất): URL đã sạch thì dự án mới là chủ của nó
  if (urlIsStale && !hasStaleParams) setOwnerProjectId(projectId);

  useEffect(() => {
    if (hasStaleParams) updateParams(resetViewParams);
  }, [hasStaleParams, updateParams]);

  const view: BoardView = urlIsStale ? 'board' : parseView(searchParams);
  const sort: SortState | null = urlIsStale ? null : parseSort(searchParams);
  // Tháng đang xem của view Lịch (YYYY-MM); null = tháng hiện tại
  const month = urlIsStale ? null : parseMonth(searchParams);

  const setView = useCallback((next: BoardView) => updateParams((p) => writeView(p, next)), [updateParams]);
  const setSort = useCallback((next: SortState | null) => updateParams((p) => writeSort(p, next)), [updateParams]);

  const setMonth = useCallback((next: string | null) => updateParams((p) => writeMonth(p, next)), [updateParams]);

  return { view, sort, month, setView, setSort, setMonth };
}
