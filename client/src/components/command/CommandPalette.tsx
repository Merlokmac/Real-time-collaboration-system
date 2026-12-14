/*
 * Bảng lệnh Ctrl+K (⌘K): gõ để nhảy nhanh tới dự án, việc của bạn hoặc chạy một lệnh.
 *
 * Cấu trúc: <CommandPalette> chỉ giữ cờ mở/đóng và đăng ký phím Ctrl+K; phần thân <PaletteDialog> chỉ được mount khi đang mở.
 * Nhờ vậy mỗi lần mở là một lần mount mới: ô nhập, lựa chọn và dữ liệu đều bắt đầu lại từ đầu, và effect tải dữ liệu tự
 * chạy lại (không cache giữa các lần mở) rồi hủy request bằng AbortController khi đóng.
 *
 * Nguồn dữ liệu (mỗi nhóm tải riêng nên một nhóm lỗi không làm hỏng nhóm kia):
 *   - Dự án: GET /projects.
 *   - Việc của bạn: GET /users/me/tasks (việc còn dở được giao cho mình). Server chưa có API tìm thẻ ở mọi dự án nên
 *     nhóm này KHÔNG tìm được thẻ chưa giao cho mình (xem backend-issues.md mục 19).
 *   - Lệnh: Tạo dự án, Việc của tôi, Hồ sơ, Đổi chế độ màu.
 *
 * Bàn phím / trợ năng (mẫu combobox + listbox của WAI-ARIA): focus luôn ở ô nhập, mục đang chọn báo qua aria-activedescendant.
 *   - ↑/↓ chọn (quay vòng), Enter chạy mục đang chọn, Esc hoặc Ctrl+K lần nữa để đóng. Esc chỉ đóng bảng lệnh (stopPropagation).
 *   - Bộ gõ tiếng Việt (Telex/VNI) đang ghép chữ (isComposing hoặc keyCode 229): bỏ qua Enter/↑/↓/Esc, nếu không Enter chọn
 *     chữ của bộ gõ sẽ bị hiểu nhầm là "chạy lệnh".
 *   - Mục đang chọn lưu theo id (không theo số thứ tự) và chỉ đặt lại về mục đầu khi chuỗi truy vấn ĐÃ CHUẨN HÓA đổi. Gõ Telex
 *     làm chữ trong ô đổi liên tục nhưng chuỗi chuẩn hóa thường giữ nguyên ("dd" → "đ" cùng ra "d"), nên lựa chọn không nhảy.
 *   - Vùng aria-live đọc số kết quả.
 *
 * Phím Ctrl+K lúc bảng lệnh đang mở không đi qua useHotkey (hook im lặng khi có lớp phủ), nên được xử lý ngay ở ô nhập để bật/tắt.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { getErrorMessage } from '../../api/client';
import { listMyTasks } from '../../api/myTasks';
import { listProjects } from '../../api/projects';
import { useHotkey } from '../../hooks/useHotkey';
import type { MyTask, ProjectSummary } from '../../types';
import { formatDueDay } from '../../utils/dates';
import { registerOverlay } from '../../utils/overlayState';
import { filterByQuery, normalizeSearch } from '../../utils/searchText';
import { NEXT_THEME, THEME_LABEL, type ThemeChoice } from '../../utils/theme';
import styles from './CommandPalette.module.css';

/** Số mục tối đa hiện trong mỗi nhóm dữ liệu, để danh sách không dài vô tận khi chưa gõ gì */
const MAX_PER_GROUP = 30;

type GroupId = 'commands' | 'projects' | 'tasks';
const GROUP_TITLE: Record<GroupId, string> = { commands: 'Lệnh', projects: 'Dự án', tasks: 'Việc của bạn' };
const GROUP_ORDER: GroupId[] = ['commands', 'projects', 'tasks'];

interface PaletteItem {
  id: string;
  group: GroupId;
  label: string;
  /** Dòng phụ nhỏ bên dưới/bên phải nhãn */
  hint?: string;
  /** Chữ dùng để lọc (nhãn + từ khóa); được chuẩn hóa bỏ dấu khi so */
  searchText: string;
  /** Sau khi chạy có trả focus về chỗ cũ không (đổi màu: có; điều hướng: không, trang mới tự lo focus) */
  restoreFocus?: boolean;
  run: () => void;
}

/** Trạng thái tải của một nhóm dữ liệu */
type Source<T> = { status: 'loading' } | { status: 'ok'; items: T[] } | { status: 'error' };

interface CommandPaletteProps {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
}

export function CommandPalette({ theme, setTheme }: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  // Phần tử đang focus trước khi mở, để trả focus về khi đóng
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useHotkey(
    'k',
    (e) => {
      // Chặn Ctrl+K của trình duyệt (focus thanh địa chỉ/tìm kiếm). Chỉ mount ở trang đã đăng nhập nên trang login không bị chặn.
      e.preventDefault();
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(true);
    },
    { mod: true, allowInInput: true },
  );

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (restoreFocus && target?.isConnected) target.focus();
  }, []);

  if (!open) return null;
  return <PaletteDialog theme={theme} setTheme={setTheme} onClose={close} />;
}

interface PaletteDialogProps extends CommandPaletteProps {
  onClose: (restoreFocus: boolean) => void;
}

function PaletteDialog({ theme, setTheme, onClose }: PaletteDialogProps) {
  const uid = useId();
  const listId = `${uid}-list`;
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  // Mục đang chọn theo id; null = mục đầu tiên đang hiện
  const [activeId, setActiveId] = useState<string | null>(null);
  const [projects, setProjects] = useState<Source<ProjectSummary>>({ status: 'loading' });
  const [tasks, setTasks] = useState<Source<MyTask>>({ status: 'loading' });

  // Khóa cuộn nền + báo cho useHotkey biết đang có lớp phủ (phím một chữ của trang bảng phải im lặng)
  useEffect(() => {
    const unregister = registerOverlay();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      unregister();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  // Tải dữ liệu mỗi lần mở; đóng bảng lệnh là hủy request
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    listProjects({ signal })
      .then((items) => setProjects({ status: 'ok', items }))
      .catch((err: unknown) => {
        if (!signal.aborted) {
          console.warn('Bảng lệnh: không tải được dự án:', getErrorMessage(err));
          setProjects({ status: 'error' });
        }
      });
    listMyTasks({ status: 'open', overdue: false }, { signal })
      .then((items) => setTasks({ status: 'ok', items }))
      .catch((err: unknown) => {
        if (!signal.aborted) {
          console.warn('Bảng lệnh: không tải được việc của bạn:', getErrorMessage(err));
          setTasks({ status: 'error' });
        }
      });
    return () => controller.abort();
  }, []);

  const go = useCallback((path: string) => navigate(path), [navigate]);

  // Danh sách mục đã lọc, nhóm theo GROUP_ORDER
  const itemsByGroup = useMemo(() => {
    const commands: PaletteItem[] = [
      { id: 'cmd-new-project', group: 'commands', label: 'Tạo dự án', searchText: 'tạo dự án mới', run: () => go('/projects?new=1') },
      { id: 'cmd-my-tasks', group: 'commands', label: 'Việc của tôi', searchText: 'việc của tôi công việc được giao', run: () => go('/my-tasks') },
      { id: 'cmd-profile', group: 'commands', label: 'Hồ sơ', searchText: 'hồ sơ tài khoản cá nhân', run: () => go('/profile') },
      {
        id: 'cmd-theme',
        group: 'commands',
        label: 'Đổi chế độ màu',
        hint: `Đang: ${THEME_LABEL[theme]} → ${THEME_LABEL[NEXT_THEME[theme]]}`,
        searchText: 'đổi chế độ màu giao diện theme',
        restoreFocus: true,
        run: () => setTheme(NEXT_THEME[theme]),
      },
    ];
    const projectItems: PaletteItem[] =
      projects.status === 'ok'
        ? projects.items.map((p) => ({
            id: `project-${p.id}`,
            group: 'projects',
            label: p.name,
            hint: p.role === 'OWNER' ? 'Chủ dự án' : 'Thành viên',
            searchText: p.name,
            run: () => go(`/projects/${p.id}`),
          }))
        : [];
    const taskItems: PaletteItem[] =
      tasks.status === 'ok'
        ? tasks.items.map((t) => ({
            id: `task-${t.id}`,
            group: 'tasks',
            label: t.title,
            // Hạn hiển thị bằng formatDueDay (cắt chuỗi ngày) để không lệch ngày theo múi giờ máy
            hint: t.dueDate ? `${t.project.name} · hạn ${formatDueDay(t.dueDate)}` : t.project.name,
            searchText: `${t.title} ${t.project.name}`,
            run: () => go(`/projects/${t.project.id}?task=${t.id}`),
          }))
        : [];
    const byGroup: Record<GroupId, PaletteItem[]> = {
      commands: filterByQuery(commands, (i) => `${i.label} ${i.searchText}`, query),
      projects: filterByQuery(projectItems, (i) => i.searchText, query).slice(0, MAX_PER_GROUP),
      tasks: filterByQuery(taskItems, (i) => i.searchText, query).slice(0, MAX_PER_GROUP),
    };
    return byGroup;
  }, [projects, tasks, query, theme, setTheme, go]);

  const flatItems = useMemo(() => GROUP_ORDER.flatMap((g) => itemsByGroup[g]), [itemsByGroup]);
  const activeItem = flatItems.find((i) => i.id === activeId) ?? flatItems[0];
  const activeIndex = activeItem ? flatItems.indexOf(activeItem) : -1;
  const optionId = (index: number) => `${uid}-opt-${index}`;

  // Cuộn mục đang chọn vào vùng nhìn thấy của danh sách
  useEffect(() => {
    if (activeIndex < 0) return;
    document.getElementById(`${uid}-opt-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, uid]);

  const loadingAny = projects.status === 'loading' || tasks.status === 'loading';
  const noResults = flatItems.length === 0 && !loadingAny;
  let liveMessage = '';
  if (noResults) liveMessage = 'Không có kết quả';
  else if (flatItems.length > 0) liveMessage = `${flatItems.length} kết quả${loadingAny ? ', đang tải thêm' : ''}`;
  else if (loadingAny) liveMessage = 'Đang tải';

  function runItem(item: PaletteItem) {
    onClose(Boolean(item.restoreFocus));
    item.run();
  }

  function handleQueryChange(raw: string) {
    // Chỉ đặt lại lựa chọn khi chuỗi đã chuẩn hóa thực sự đổi (xem comment đầu file về Telex)
    if (normalizeSearch(raw) !== normalizeSearch(query)) setActiveId(null);
    setQuery(raw);
  }

  function moveActive(step: 1 | -1) {
    if (flatItems.length === 0) return;
    const from = activeIndex < 0 ? 0 : activeIndex;
    setActiveId(flatItems[(from + step + flatItems.length) % flatItems.length].id);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Ctrl+K / ⌘K lần nữa: đóng (useHotkey không chạy được khi có lớp phủ)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
      return;
    }
    // Bộ gõ đang ghép chữ: các phím này thuộc về bộ gõ
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose(true);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeItem) runItem(activeItem);
    } else if (e.key === 'Tab') {
      // Chỉ có một ô nhập; giữ focus trong bảng lệnh
      e.preventDefault();
    }
  }

  // Chỉ đóng khi bấm đúng vào nền tối
  const mouseDownOnBackdrop = useRef(false);

  function renderStatus(source: Source<unknown>, errorText: string) {
    if (source.status === 'loading') return <div className={styles.status} role="presentation">Đang tải…</div>;
    if (source.status === 'error') return <div className={`${styles.status} ${styles.statusError}`} role="presentation">{errorText}</div>;
    return null;
  }

  let runningIndex = 0;
  return createPortal(
    <div
      className={styles.backdrop}
      onMouseDown={(e) => {
        mouseDownOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (mouseDownOnBackdrop.current && e.target === e.currentTarget) onClose(true);
      }}
    >
      {/* onKeyDown ở khung ngoài: mọi phím gõ trong ô nhập nổi lên đây */}
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label="Bảng lệnh" onKeyDown={handleKeyDown}>
        <input
          autoFocus
          className={styles.input}
          type="text"
          role="combobox"
          aria-label="Tìm dự án, việc của bạn hoặc lệnh"
          aria-expanded={flatItems.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
          placeholder="Tìm dự án, việc của bạn, lệnh…"
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <div id={listId} className={styles.list} role="listbox" aria-label="Kết quả">
          {GROUP_ORDER.map((group) => {
            const items = itemsByGroup[group];
            const source = group === 'projects' ? projects : group === 'tasks' ? tasks : null;
            const statusRow =
              group === 'projects'
                ? renderStatus(projects, 'Không tải được danh sách dự án.')
                : group === 'tasks'
                  ? renderStatus(tasks, 'Không tải được việc của bạn.')
                  : null;
            // Nhóm trống và không có gì để báo thì không hiện tiêu đề
            if (items.length === 0 && !statusRow) return null;
            const headingId = `${uid}-group-${group}`;
            return (
              <div key={group} role="group" aria-labelledby={headingId} className={styles.group}>
                <div id={headingId} className={styles.groupTitle} role="presentation">
                  {GROUP_TITLE[group]}
                  {group === 'tasks' && source?.status === 'ok' && <span className={styles.groupNote}> · chỉ việc được giao cho bạn</span>}
                </div>
                {statusRow}
                {items.map((item) => {
                  const index = runningIndex++;
                  const selected = index === activeIndex;
                  return (
                    <div
                      key={item.id}
                      id={optionId(index)}
                      role="option"
                      aria-selected={selected}
                      className={`${styles.option} ${selected ? styles.selected : ''}`}
                      // Giữ focus ở ô nhập khi bấm chuột
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseMove={() => {
                        if (!selected) setActiveId(item.id);
                      }}
                      onClick={() => runItem(item)}
                    >
                      <span className={styles.optionLabel}>{item.label}</span>
                      {item.hint && <span className={styles.optionHint}>{item.hint}</span>}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {noResults && <div className={styles.empty}>Không có kết quả</div>}
        </div>
        <p className={styles.footer} aria-hidden="true">
          ↑↓ chọn · Enter mở · Esc đóng
        </p>
        <div className={styles.srOnly} role="status" aria-live="polite">
          {liveMessage}
        </div>
      </div>
    </div>,
    document.body,
  );
}
