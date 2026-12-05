/*
 * Danh sách thành viên dự án để chọn người phụ trách / lọc theo người làm (và sau này gợi ý @nhắc tên).
 *
 * Vì sao tách thành hook dùng chung: trước đây BoardFilters và TaskDetail mỗi nơi tự gọi GET /members,
 * nên mở trang bảng là có hai request giống nhau. Giờ BoardPage gọi hook này MỘT lần rồi truyền xuống.
 *
 * Quy tắc:
 *   - Tải một lần mỗi dự án; `membersVersion` tăng (có người vào / bị xóa khỏi dự án) thì tải lại.
 *   - Trả `null` khi chưa tải xong (nơi dùng hiện "Đang tải…").
 *   - Lỗi lần đầu → trả mảng rỗng (ô chọn chỉ còn "Chưa giao"; các chức năng khác vẫn dùng được).
 *     Lỗi khi tải LẠI → giữ danh sách đang có, không làm trống ô chọn.
 *   - Đổi dự án thì bỏ danh sách của dự án cũ (so `projectId` lưu kèm), request cũ bị hủy bằng AbortController.
 */
import { useEffect, useState } from 'react';
import { listMembers } from '../api/members';
import type { ProjectMember } from '../types';

type MembersState = { projectId: string; items: ProjectMember[] };

export function useMemberOptions(projectId: string, membersVersion: number): ProjectMember[] | null {
  const [state, setState] = useState<MembersState | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listMembers(projectId, { signal: controller.signal })
      .then((items) => setState({ projectId, items }))
      .catch(() => {
        if (!controller.signal.aborted) setState((prev) => (prev?.projectId === projectId ? prev : { projectId, items: [] }));
      });
    return () => controller.abort();
    // membersVersion chỉ để tải lại khi danh sách thành viên đổi
  }, [projectId, membersVersion]);

  return state?.projectId === projectId ? state.items : null;
}
