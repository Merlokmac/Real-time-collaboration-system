/*
 * Hàm thuần cho chế độ xem Lịch (không đọc giờ máy ngoài `todayKey` của utils/dates.ts, không gọi API).
 *
 * Mọi ngày là CHUỖI "YYYY-MM-DD" (ngày lịch, không có múi giờ), cùng dạng với `dueDateKey(task)`. Khi cần cộng ngày
 * thì tính trên `Date.UTC` rồi đọc lại bằng `getUTC*`: UTC không có ngày đổi giờ mùa hè nên "cộng 1 ngày" luôn đúng
 * 1 ngày, ở bất kỳ múi giờ nào của máy (cộng ngày trên Date theo giờ máy có thể nhảy sai ở ngày đổi giờ).
 * Tháng là chuỗi "YYYY-MM" (khớp ?month= trên URL).
 */
import type { Task } from '../types';
import { dueDateKey } from './dates';

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, '0');

/** Chuỗi ngày → số mili giây UTC của 00:00 ngày đó. */
function dayToUtc(key: string): number {
  const [year, month, day] = key.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

function utcToDay(ms: number): string {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Cộng `days` ngày (có thể âm) vào một ngày YYYY-MM-DD. */
export function addDays(key: string, days: number): string {
  return utcToDay(dayToUtc(key) + days * DAY_MS);
}

/** Thứ của một ngày, tuần bắt đầu thứ Hai: 0 = Thứ Hai ... 6 = Chủ nhật. */
export function weekdayIndex(key: string): number {
  return (new Date(dayToUtc(key)).getUTCDay() + 6) % 7;
}

/** "2026-12-31" → "2026-12" */
export const monthOfDay = (key: string): string => key.slice(0, 7);

/** Đọc ?month= (YYYY-MM hợp lệ), không hợp lệ thì null. */
export function parseMonth(params: URLSearchParams): string | null {
  const value = params.get('month');
  return value && MONTH_PATTERN.test(value) ? value : null;
}

export function writeMonth(params: URLSearchParams, month: string | null): void {
  if (month) params.set('month', month);
  else params.delete('month');
}

/** Tháng trước / sau (delta âm / dương). */
export function shiftMonth(month: string, delta: number): string {
  const [year, m] = month.split('-').map(Number);
  const index = year * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/** "2026-12" → "Tháng 12 năm 2026" */
export function formatMonthTitle(month: string): string {
  const [year, m] = month.split('-');
  return `Tháng ${Number(m)} năm ${year}`;
}

export interface CalendarCell {
  /** YYYY-MM-DD */
  key: string;
  /** Số ngày trong tháng (1–31) để hiển thị */
  day: number;
  /** Ngày thuộc tháng đang xem (false = ngày đệm của tháng trước / sau) */
  inMonth: boolean;
}

/** Lưới 6 tuần × 7 ngày (42 ô), tuần bắt đầu thứ Hai, ngày đầu tiên là thứ Hai của tuần chứa mùng 1. */
export function buildMonthGrid(month: string): CalendarCell[] {
  const first = `${month}-01`;
  const start = addDays(first, -weekdayIndex(first));
  return Array.from({ length: 42 }, (_, i) => {
    const key = addDays(start, i);
    return { key, day: Number(key.slice(8, 10)), inMonth: monthOfDay(key) === month };
  });
}

/** Gom thẻ theo ngày của hạn; thẻ không có hạn đứng riêng. Giữ thứ tự đầu vào trong từng nhóm. */
export function groupTasksByDay<T extends { task: Task }>(items: T[]): { byDay: Map<string, T[]>; noDue: T[] } {
  const byDay = new Map<string, T[]>();
  const noDue: T[] = [];
  for (const item of items) {
    const key = dueDateKey(item.task);
    if (!key) {
      noDue.push(item);
      continue;
    }
    const list = byDay.get(key);
    if (list) list.push(item);
    else byDay.set(key, [item]);
  }
  return { byDay, noDue };
}
