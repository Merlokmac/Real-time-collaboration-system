/**
 * Dựng mẫu cho dự án vừa tạo (G11). Server không có API "tạo dự án từ mẫu", nên client chạy TUẦN TỰ:
 *   1. getBoard: lấy id của 3 cột mặc định (server tạo sẵn);
 *   2. PATCH từng cột mặc định (chỉ khi tên/isDone khác);
 *   3. POST các cột còn lại (server luôn thêm vào cuối nên thứ tự mẫu tự đúng, không cần move);
 *   4. POST từng nhãn.
 * Chuỗi này KHÔNG nguyên tử (không có transaction): lỗi giữa chừng thì dừng, giữ nguyên phần đã dựng và báo
 * đã làm được bao nhiêu. Tuyệt đối không xóa cột và không xóa dự án để "dọn" (xem backend-issues.md mục 20).
 * Chạy tuần tự (không song song) để cột mới nối đúng thứ tự.
 */
import { getErrorMessage } from './client';
import { getBoard } from './board';
import { createColumn, updateColumn } from './columns';
import { createLabel } from './labels';
import { planTemplateSteps, SERVER_DEFAULT_COLUMNS, type ProjectTemplate } from '../utils/projectTemplates';

/** Lỗi ở một bước dựng mẫu. `done`/`total` đếm request dựng mẫu (không gồm createProject), getBoard là request đầu. */
export class TemplateApplyError extends Error {
  readonly done: number;
  readonly total: number;
  readonly step: string;
  readonly cause: unknown;

  constructor(done: number, total: number, step: string, cause: unknown) {
    super(`Lỗi khi ${step} (${done}/${total}): ${getErrorMessage(cause)}`);
    this.name = 'TemplateApplyError';
    this.done = done;
    this.total = total;
    this.step = step;
    this.cause = cause;
  }
}

/**
 * @param onProgress gọi sau mỗi request thành công với (đã xong, tổng). Tổng được tính ngay sau getBoard
 *   (cần biết cột mặc định thật để biết phải PATCH bao nhiêu cột); trước đó gọi onProgress(0, tổng dự kiến).
 */
export async function applyProjectTemplate(
  projectId: string,
  template: ProjectTemplate,
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  // Tổng dự kiến theo 3 cột mặc định chuẩn của server; được tính lại khi đã đọc cột thật
  let total = 1 + planTemplateSteps(template).length;
  let done = 0;
  onProgress(done, total);

  let columns;
  try {
    columns = (await getBoard(projectId, {}, { signal })).columns;
  } catch (err) {
    throw new TemplateApplyError(done, total, 'đọc các cột mặc định', err);
  }
  done = 1;
  if (columns.length < SERVER_DEFAULT_COLUMNS.length) {
    throw new TemplateApplyError(done, total, 'đọc các cột mặc định', new Error('Dự án mới có ít hơn 3 cột mặc định'));
  }

  const steps = planTemplateSteps(template, columns);
  total = 1 + steps.length;
  onProgress(done, total);

  for (const step of steps) {
    if (signal?.aborted) throw new TemplateApplyError(done, total, step.text, new DOMException('Đã hủy', 'AbortError'));
    try {
      if (step.kind === 'update-column') {
        await updateColumn(projectId, columns[step.index].id, step.changes);
      } else if (step.kind === 'create-column') {
        await createColumn(projectId, step.column);
      } else {
        await createLabel(projectId, step.label);
      }
    } catch (err) {
      throw new TemplateApplyError(done, total, step.text, err);
    }
    done += 1;
    onProgress(done, total);
  }
}
