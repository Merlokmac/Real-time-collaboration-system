/**
 * Mẫu dự án (G11): bộ cột + nhãn dựng sẵn để người dùng không phải tạo từng cái bằng tay.
 *
 * Vì sao dựng ở client: `POST /projects` chỉ nhận { name, description } và luôn tạo 3 cột cố định
 * ("Cần làm", "Đang làm", "Hoàn thành" - cột cuối isDone). Muốn có mẫu phải gọi thêm một chuỗi request
 * (xem applyProjectTemplate trong api/projectTemplate.ts và client/docs/backend-issues.md mục 20).
 *
 * Quy tắc thiết kế mẫu (để chuỗi request chỉ có "sửa" và "thêm", KHÔNG BAO GIỜ xóa cột):
 *   - mẫu có cột tùy chỉnh phải có >= 3 cột: 3 cột đầu dùng lại 3 cột mặc định của server (đổi tên/cờ nếu khác),
 *     các cột còn lại được thêm vào cuối (server luôn thêm cột mới vào cuối nên thứ tự tự đúng);
 *   - chỉ cột cuối cùng là cột hoàn thành;
 *   - màu nhãn lấy từ LABEL_PALETTE (đã kiểm tương phản chữ), tên nhãn không trùng trong một mẫu (server trả 409 nếu trùng).
 */
import { LABEL_PALETTE } from './labelColors';
import { LIMITS } from './validation';

export interface TemplateColumn {
  name: string;
  isDone: boolean;
}

export interface TemplateLabel {
  name: string;
  /** "#RRGGBB" */
  color: string;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  /** Rỗng = giữ nguyên 3 cột mặc định của server */
  columns: TemplateColumn[];
  labels: TemplateLabel[];
}

/** 3 cột mà server tự tạo cho mọi dự án mới (theo thứ tự). Là giả định để lập kế hoạch; lúc dựng thật dùng getBoard. */
export const SERVER_DEFAULT_COLUMNS: readonly TemplateColumn[] = [
  { name: 'Cần làm', isDone: false },
  { name: 'Đang làm', isDone: false },
  { name: 'Hoàn thành', isDone: true },
];

/** Lấy màu theo tên trong LABEL_PALETTE để không gõ lại mã hex; sai tên thì lỗi ngay khi tải module. */
function paletteColor(name: string): string {
  const found = LABEL_PALETTE.find((c) => c.name === name);
  if (!found) throw new Error(`Không có màu "${name}" trong LABEL_PALETTE`);
  return found.color;
}

const col = (name: string, isDone = false): TemplateColumn => ({ name, isDone });
const label = (name: string, colorName: string): TemplateLabel => ({ name, color: paletteColor(colorName) });

export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  {
    id: 'blank',
    name: 'Trống',
    description: 'Ba cột mặc định, tự thêm cột và nhãn sau.',
    columns: [],
    labels: [],
  },
  {
    id: 'scrum',
    name: 'Scrum',
    description: 'Quản lý sprint phát triển phần mềm.',
    columns: [col('Backlog'), col('Sprint'), col('Đang làm'), col('Kiểm thử'), col('Hoàn thành', true)],
    labels: [label('Bug', 'Đỏ'), label('Tính năng', 'Xanh dương'), label('Cải tiến', 'Xanh ngọc'), label('Khẩn cấp', 'Cam')],
  },
  {
    id: 'event',
    name: 'Sự kiện',
    description: 'Chuẩn bị và tổ chức một sự kiện.',
    columns: [col('Ý tưởng'), col('Cần chuẩn bị'), col('Đang chuẩn bị'), col('Sẵn sàng'), col('Hoàn tất', true)],
    labels: [label('Địa điểm', 'Lục'), label('Truyền thông', 'Tím'), label('Khách mời', 'Hồng'), label('Tài chính', 'Nâu')],
  },
  {
    id: 'study',
    name: 'Học tập',
    description: 'Theo dõi môn học, bài tập và kỳ thi.',
    columns: [col('Cần học'), col('Đang học'), col('Ôn tập'), col('Đã nắm vững', true)],
    labels: [label('Bài giảng', 'Lam'), label('Bài tập', 'Chàm'), label('Đồ án', 'Cam'), label('Thi', 'Đỏ')],
  },
];

export const DEFAULT_TEMPLATE_ID = 'blank';

export function findTemplate(id: string): ProjectTemplate {
  return PROJECT_TEMPLATES.find((t) => t.id === id) ?? PROJECT_TEMPLATES[0];
}

/** Một request trong chuỗi dựng mẫu (chưa tính getBoard - bước đọc cột mặc định luôn chạy trước). */
export type TemplateStep =
  | { kind: 'update-column'; index: number; changes: { name?: string; isDone?: boolean }; text: string }
  | { kind: 'create-column'; column: TemplateColumn; text: string }
  | { kind: 'create-label'; label: TemplateLabel; text: string };

/**
 * Lập danh sách request cần gọi SAU getBoard. Hàm thuần: `current` là các cột mặc định hiện có (mặc định
 * SERVER_DEFAULT_COLUMNS). Chỉ sinh bước "sửa" cho cột thật sự khác (đổi tên và/hoặc cờ isDone, gộp vào một PATCH).
 * Mẫu không có cột tùy chỉnh thì không có bước cột nào.
 */
export function planTemplateSteps(
  template: ProjectTemplate,
  current: readonly TemplateColumn[] = SERVER_DEFAULT_COLUMNS,
): TemplateStep[] {
  const steps: TemplateStep[] = [];
  template.columns.forEach((wanted, i) => {
    if (i < current.length) {
      const changes: { name?: string; isDone?: boolean } = {};
      if (current[i].name !== wanted.name) changes.name = wanted.name;
      if (current[i].isDone !== wanted.isDone) changes.isDone = wanted.isDone;
      if (Object.keys(changes).length > 0) {
        steps.push({ kind: 'update-column', index: i, changes, text: `đổi cột "${current[i].name}" thành "${wanted.name}"` });
      }
    } else {
      steps.push({ kind: 'create-column', column: wanted, text: `thêm cột "${wanted.name}"` });
    }
  });
  for (const l of template.labels) steps.push({ kind: 'create-label', label: l, text: `thêm nhãn "${l.name}"` });
  return steps;
}

/**
 * Tổng số request dựng mẫu (không tính createProject). Mẫu Trống = 0: không gọi gì thêm, kể cả getBoard.
 * Mẫu khác = 1 (getBoard) + số bước.
 */
export function countTemplateRequests(template: ProjectTemplate): number {
  const steps = planTemplateSteps(template);
  const needsAnything = template.columns.length > 0 || template.labels.length > 0;
  return needsAnything ? 1 + steps.length : 0;
}

/** Kiểm các ràng buộc cứng của mẫu (dùng cho script kiểm tra); trả danh sách lỗi, rỗng là hợp lệ. */
export function validateTemplate(template: ProjectTemplate): string[] {
  const problems: string[] = [];
  const { columns, labels } = template;
  if (columns.length > 0 && columns.length < SERVER_DEFAULT_COLUMNS.length) problems.push('ít hơn 3 cột');
  columns.forEach((c, i) => {
    if (c.name.trim().length === 0 || c.name.length > LIMITS.columnNameMax) problems.push(`tên cột ${i + 1} không hợp lệ`);
    if (c.isDone !== (i === columns.length - 1)) problems.push(`cờ isDone sai ở cột ${i + 1}`);
  });
  const seen = new Set<string>();
  for (const l of labels) {
    if (l.name.trim().length === 0 || l.name.length > LIMITS.labelNameMax) problems.push(`tên nhãn "${l.name}" không hợp lệ`);
    if (seen.has(l.name)) problems.push(`trùng nhãn "${l.name}"`);
    seen.add(l.name);
    if (!LABEL_PALETTE.some((c) => c.color === l.color)) problems.push(`màu nhãn "${l.name}" ngoài LABEL_PALETTE`);
  }
  return problems;
}
