/*
 * Trang bảng Kanban của một dự án (/projects/:projectId).
 *
 * Dữ liệu và thao tác nằm trong useBoard; trang này chỉ lo hiển thị các trạng thái:
 *   - lần đầu đang tải → vòng quay
 *   - 404 → "Dự án không tồn tại hoặc bạn không có quyền" (server trả 404 cả khi mình không phải thành viên,
 *     để người ngoài không dò được dự án nào tồn tại)
 *   - lỗi khác (mất mạng, lỗi server) → thông báo + nút Thử lại
 *   - có dữ liệu → tiêu đề dự án + bảng
 *   - kéo thả thất bại → thẻ/cột đã được useBoard đưa về chỗ cũ; trang hiện thông báo lỗi nổi ở dưới
 *   - URL có ?task=<id> → mở chi tiết thẻ đó (TaskDetail)
 *   - URL có ?q=&assignee=&label=&overdue=1 → bộ lọc bảng (BoardFilters). URL là nguồn sự thật; mọi thay đổi URL
 *     (mở/đóng thẻ, đổi lọc, ghi ô tìm kiếm sau debounce) đi qua MỘT hàm `updateParams`, xem comment ở đó.
 *   - realtime (useBoardRealtime): thay đổi của người khác hiện ngay; bị xóa khỏi dự án → về Dự án của tôi
 *   - khung phụ bên phải (drawer) có các tab Trò chuyện (ChatPanel của Người 3) | Thành viên (MembersPanel) | Hoạt động (ActivityFeed); mời thành
 *     viên và cài đặt dự án (chỉ chủ dự án). Cả các panel luôn mount, chỉ ẩn bằng `hidden`: ChatPanel không mất tin
 *     nhắn / danh sách online khi chuyển tab hoặc đóng khung, MembersPanel nhận sự kiện member:* kể cả khi đang đóng,
 *     ActivityFeed chỉ bắt đầu tải khi tab Hoạt động được mở lần đầu rồi giữ listener realtime từ đó.
 *     Mỗi panel có `key={projectId}` nên đổi dự án là dựng lại từ đầu, không sót dữ liệu của dự án cũ.
 *   - sự kiện dự án/thành viên (useBoardRealtime): đổi tên dự án, đổi vai trò của mình (nút chủ dự án hiện/ẩn ngay),
 *     thành viên bị xóa (danh sách người làm tải lại), thẻ đang mở bị người khác xóa (TaskDetail báo)
 *
 * Không dùng PageContainer: bảng phải chiếm hết chiều ngang và chiều cao còn lại để cuộn ngang.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, getErrorMessage } from '../api/client';
import { ActivityFeed } from '../components/activity/ActivityFeed';
import { Board } from '../components/board/Board';
import { BoardFilters, type BoardFiltersHandle } from '../components/board/BoardFilters';
import { LabelManager } from '../components/board/LabelManager';
import { QuickEditToast } from '../components/board/QuickEditToast';
import { ViewSwitcher } from '../components/board/ViewSwitcher';
import { CalendarView } from '../components/calendar/CalendarView';
import { ShortcutsHelpModal } from '../components/command/ShortcutsHelpModal';
import { ChatPanel } from '../components/chat/ChatPanel';
import { Button } from '../components/common/Button';
import { DropdownMenu } from '../components/common/DropdownMenu';
import { ErrorMessage } from '../components/common/ErrorMessage';
import { Spinner } from '../components/common/Spinner';
import { InviteMemberDialog } from '../components/invitations/InviteMemberDialog';
import { BulkTaskList } from '../components/list/BulkTaskList';
import { MembersPanel } from '../components/members/MembersPanel';
import { ProjectSettingsModal } from '../components/project/ProjectSettingsModal';
import { ProjectStatsModal } from '../components/project/ProjectStatsModal';
import { TaskDetail } from '../components/task/TaskDetail';
import { VideoCallPanel } from '../components/video/VideoCallPanel';
import { useAuth } from '../hooks/useAuth';
import { useBoard } from '../hooks/useBoard';
import { useCollapsedColumns } from '../hooks/useCollapsedColumns';
import { useBoardRealtime } from '../hooks/useBoardRealtime';
import { useBoardView } from '../hooks/useBoardView';
import { useDebounce } from '../hooks/useDebounce';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useHotkey } from '../hooks/useHotkey';
import { useMemberOptions } from '../hooks/useMemberOptions';
import { useQuickEdit } from '../hooks/useQuickEdit';
import { MEDIA } from '../styles/breakpoints';
import type { ProjectRole, Task } from '../types';
import { findTask } from '../utils/boardState';
import { parseFilter, writeFilter } from '../utils/boardFilter';
import type { BoardView } from '../utils/boardView';
import styles from './BoardPage.module.css';

/** Các tab của khung phụ bên phải, theo thứ tự hiển thị */
type DrawerTab = 'chat' | 'members' | 'activity';
const DRAWER_TAB_LABEL: Record<DrawerTab, string> = { chat: 'Trò chuyện', members: 'Thành viên', activity: 'Hoạt động' };
const DRAWER_TABS: DrawerTab[] = ['chat', 'members', 'activity'];
/** Thứ tự nút trên thanh công cụ máy tính */
const TOOLBAR_TAB_ORDER: DrawerTab[] = ['members', 'activity', 'chat'];

/** Màn hình điện thoại (<= 640px): thanh công cụ chỉ còn vài nút, các panel phụ gom sau nút "Bảng phụ" */
function subscribeMobile(onChange: () => void) {
  const query = window.matchMedia(MEDIA.mobile);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
const getIsMobile = () => window.matchMedia(MEDIA.mobile).matches;

// Mảng rỗng dùng chung (không tạo mảng mới mỗi lần vẽ) cho lúc bảng chưa tải xong
const NO_COLUMNS: never[] = [];
// Các chế độ xem hiện có (xem utils/boardView.ts)
const VIEWS: BoardView[] = ['board', 'list', 'calendar'];

export function BoardPage() {
  // Route /projects/:projectId luôn có tham số này
  const { projectId = '' } = useParams<{ projectId: string }>();
  // URL là nguồn sự thật của bộ lọc (?q=&assignee=&label=&overdue=) và của thẻ đang mở (?task=)
  const [searchParams, setSearchParams] = useSearchParams();
  // Nhãn vừa bị xóa trong khi đang lọc theo nó (xem handleLabelDeleted): coi như đã bỏ khỏi bộ lọc NGAY, không đợi URL.
  const [goneLabelId, setGoneLabelId] = useState<string | null>(null);
  const filter = useMemo(() => {
    const parsed = parseFilter(searchParams);
    return goneLabelId !== null && parsed.labelId === goneLabelId ? { ...parsed, labelId: undefined } : parsed;
  }, [searchParams, goneLabelId]);
  // URL đã được dọn xong (không còn ?label= của nhãn đó) thì thôi che: khỏi giữ id nhãn cũ mãi trong state.
  // Đổi state ngay lúc render là cách React khuyến nghị cho state dẫn xuất.
  if (goneLabelId !== null && parseFilter(searchParams).labelId !== goneLabelId) setGoneLabelId(null);
  const {
    project,
    board,
    error,
    loading,
    boardPartial,
    filterError,
    reload,
    retry,
    applyUpdate,
    applyProjectUpdate,
    applyProjectRole,
    createColumn,
    renameColumn,
    setColumnDone,
    deleteColumn,
    createLabel,
    updateLabel,
    deleteLabel,
    createTask,
    updateTask,
    deleteTask,
    refreshTask,
    forgetTask,
    moveTask,
    moveTaskToEnd,
    patchTaskOptimistic,
    getLatestTask,
    moveColumn,
    savingTaskIds,
    savingColumnIds,
  } = useBoard(projectId, filter);
  useDocumentTitle(project?.name ?? 'Bảng dự án');
  const navigate = useNavigate();
  const location = useLocation();
  // Thông báo từ trang trước (tạo dự án từ mẫu dựng chưa xong): đọc một lần lúc mở trang, hiện bằng toast sẵn có,
  // rồi xóa khỏi history state (replace) để tải lại trang không hiện lại. Trang cha luôn remount BoardPage khi vào từ Dự án của tôi.
  const [moveError, setMoveError] = useState<string | null>(() => {
    const notice = (location.state as { notice?: unknown } | null)?.notice;
    return typeof notice === 'string' ? notice : null;
  });
  useEffect(() => {
    if ((location.state as { notice?: unknown } | null)?.notice === undefined) return;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location.state, location.pathname, location.search, navigate]);
  // Khung phụ bên phải: mở/đóng và đang ở tab nào (nhớ tab cuối để nút "Bảng phụ" trên điện thoại mở lại đúng chỗ)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('chat');
  const isMobile = useSyncExternalStore(subscribeMobile, getIsMobile);
  const drawerId = useId();
  const tabRefs = useRef<Partial<Record<DrawerTab, HTMLButtonElement | null>>>({});
  const [inviting, setInviting] = useState(false);
  const [managingLabels, setManagingLabels] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const { user } = useAuth();
  // Cột đang thu gọn (nhớ theo người dùng + dự án, chỉ ở trình duyệt này)
  const { collapsedIds, toggleCollapsed } = useCollapsedColumns(user?.id ?? '', projectId, board?.columns ?? NO_COLUMNS);
  // Tăng khi có người vào / bị xóa khỏi dự án: các nơi giữ bản sao danh sách thành viên (chi tiết thẻ, bộ lọc) tải lại
  const [membersVersion, setMembersVersion] = useState(0);
  // Đang chạy thao tác hàng loạt (view Danh sách): khóa bộ chuyển chế độ xem
  const [bulkBusy, setBulkBusy] = useState(false);
  const members = useMemberOptions(projectId, membersVersion);
  const { toast: quickEditToast, quickEdit, dismissToast: dismissQuickEditToast } = useQuickEdit(patchTaskOptimistic);
  // Thẻ vừa bị NGƯỜI KHÁC xóa (socket task:deleted); chỉ có nghĩa khi trùng thẻ đang mở (`?task=`)
  const [deletedTaskId, setDeletedTaskId] = useState<string | null>(null);

  // Thông báo lỗi kéo thả tự ẩn sau 6 giây (vẫn có nút đóng)
  useEffect(() => {
    if (!moveError) return;
    const timer = window.setTimeout(() => setMoveError(null), 6000);
    return () => window.clearTimeout(timer);
  }, [moveError]);

  const handleMoveError = useCallback(
    (what: string, err: unknown) => {
      setMoveError(`Không ${what} được, đã đưa về chỗ cũ. ${getErrorMessage(err)}`);
      // 404: thẻ/cột đã bị người khác xóa → tải lại bảng để thấy đúng hiện trạng
      if (err instanceof ApiError && err.code === 'NOT_FOUND') reload();
    },
    [reload],
  );

  const handleMoveTask = useCallback(
    (taskId: string, toColumnId: string, toIndex: number) => {
      setMoveError(null);
      moveTask(taskId, toColumnId, toIndex).catch((err: unknown) => handleMoveError('chuyển thẻ', err));
    },
    [moveTask, handleMoveError],
  );

  const handleMoveColumn = useCallback(
    (columnId: string, toIndex: number) => {
      setMoveError(null);
      moveColumn(columnId, toIndex).catch((err: unknown) => handleMoveError('đổi vị trí cột', err));
    },
    [moveColumn, handleMoveError],
  );

  /*
   * MỘT hàm duy nhất ghi URL, dùng cho openTask, closeTask, đổi bộ lọc và ghi ô tìm kiếm.
   * Luôn `replace: true` (Back không phải lùi qua từng lần gõ / mở thẻ) và luôn đọc `prev` mới nhất rồi chỉ sửa
   * tham số của mình, nên bộ lọc không ghi đè ?task= và ngược lại. Nếu mỗi nơi tự gọi setSearchParams với bản
   * sao URL lấy lúc render thì lần ghi sau (ví dụ debounce ô tìm kiếm chạy ngay sau khi mở thẻ) sẽ xóa mất lần trước.
   */
  const updateParams = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          mutate(next);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // Chế độ xem (?view=) và cách sắp xếp Danh sách (?sort=&dir=): đọc/ghi qua updateParams ở trên
  const { view, sort, month, setView, setSort, setMonth } = useBoardView(projectId, searchParams, updateParams);

  // Thẻ đang mở lưu trên URL (?task=<id>) để tải lại trang hoặc gửi đường dẫn vẫn mở đúng thẻ.
  const openTaskId = searchParams.get('task');
  const openTask = useCallback((task: Task) => updateParams((p) => p.set('task', task.id)), [updateParams]);
  const closeTask = useCallback(() => updateParams((p) => p.delete('task')), [updateParams]);
  // Bấm tên thẻ trong lịch sử hoạt động: chỉ có id thẻ (không có object Task) nên ghi ?task= trực tiếp
  const openTaskById = useCallback((taskId: string) => updateParams((p) => p.set('task', taskId)), [updateParams]);
  // Tên HIỆN TẠI của thẻ cho lịch sử hoạt động (thẻ đã đổi tên vẫn hiện tên mới); undefined nếu bảng không có thẻ đó
  const resolveTaskTitle = useCallback((taskId: string) => (board ? findTask(board, taskId)?.title : undefined), [board]);

  // ---------- Bộ lọc ----------
  // Ô tìm kiếm có chữ đang gõ (qInput) tách khỏi URL: URL chỉ cập nhật sau khi ngừng gõ 300ms.
  const urlQ = filter.q ?? '';
  const [qInput, setQInput] = useState(urlQ);
  const debouncedQ = useDebounce(qInput, 300);
  const [prevUrlQ, setPrevUrlQ] = useState(urlQ);

  // URL đổi từ bên ngoài (Back, Xóa lọc, dán đường dẫn) → đặt lại ô tìm kiếm cho khớp.
  // Phân biệt với "chính mình vừa ghi": lúc đó `debouncedQ` (giá trị đã ghi) bằng `urlQ`. Nếu cứ đặt lại thì
  // người dùng gõ thêm chữ trong lúc URL đang cập nhật sẽ bị xóa mất chữ vừa gõ (qInput đi trước URL).
  // (Đổi state ngay trong lúc render là cách React khuyến nghị cho state dẫn xuất từ props/URL.)
  if (urlQ !== prevUrlQ) {
    setPrevUrlQ(urlQ);
    if (urlQ !== debouncedQ.trim()) setQInput(urlQ);
  }

  // Sang dự án khác (BoardPage được dùng lại, không unmount): bỏ chữ đang gõ dở của dự án cũ. Đổi `qInput` làm
  // hẹn giờ debounce cũ bị hủy, nên chữ cũ không kịp ghi vào URL của dự án mới.
  const [prevProjectId, setPrevProjectId] = useState(projectId);
  if (projectId !== prevProjectId) {
    setPrevProjectId(projectId);
    setQInput(urlQ);
    setStatsOpen(false);
  }

  // Ghi URL khi chữ đã ổn định 300ms. Chỉ ghi khi KHÁC q trên URL: tránh điều hướng thừa lúc mount và
  // vòng lặp URL -> qInput -> URL. Cố ý chỉ phụ thuộc `debouncedQ`: nếu URL đổi (Back) mà chữ debounce chưa đổi
  // thì không được ghi đè URL bằng chữ cũ.
  useEffect(() => {
    const next = debouncedQ.trim();
    if (next === urlQ) return;
    updateParams((p) => writeFilter(p, { ...parseFilter(p), q: next }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const handleFilterChange = useCallback(
    (patch: Pick<typeof filter, 'assigneeId' | 'labelId' | 'overdue'>) =>
      updateParams((p) => writeFilter(p, { ...parseFilter(p), ...patch })),
    [updateParams],
  );

  const handleClearFilter = useCallback(() => {
    setQInput('');
    updateParams((p) => writeFilter(p, {}));
  }, [updateParams]);

  // Thông báo ngắn trên thanh lọc (tạo thẻ khi đang lọc), tự ẩn sau 6 giây
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // ---------- Nhãn bị xóa khi đang lọc theo nhãn đó ----------
  // Đọc bộ lọc mới nhất qua ref để callback ổn định (nó nằm trong deps của effect socket phía dưới)
  const labelFilterRef = useRef(filter.labelId);
  useEffect(() => {
    labelFilterRef.current = filter.labelId;
  });
  /**
   * Nhãn `labelId` vừa bị xóa (người khác xóa qua label:deleted, hoặc chính mình xóa xong). Đang lọc theo nhãn đó thì gỡ
   * `?label=` ngay trong cùng tick với việc bỏ nhãn khỏi bảng: nếu để lại, ô lọc hiện "Không rõ", bảng 0 thẻ và có thể
   * gửi request /board?labelId=<đã xóa>. Đổi tên/màu nhãn không ảnh hưởng bộ lọc (lọc theo id).
   */
  const handleLabelDeleted = useCallback(
    (labelId: string) => {
      if (labelFilterRef.current !== labelId) return;
      // react-router cập nhật URL qua startTransition nên có thể trễ một nhịp so với state của bảng. setGoneLabelId được
      // React gộp cùng đợt với việc bỏ nhãn khỏi bảng, nên ô lọc không bao giờ có lúc hiện "Không rõ" và không có request
      // /board?labelId=<đã xóa>; URL được dọn ngay sau đó.
      setGoneLabelId(labelId);
      updateParams((p) => writeFilter(p, { ...parseFilter(p), labelId: undefined }));
      setNotice('Nhãn đang lọc đã bị xóa.');
    },
    [updateParams],
  );
  const handleDeleteLabel = useCallback(
    async (labelId: string) => {
      await deleteLabel(labelId);
      handleLabelDeleted(labelId);
    },
    [deleteLabel, handleLabelDeleted],
  );

  /** Bấm nút tab trên thanh công cụ (máy tính): đang mở đúng tab đó thì đóng khung, không thì mở/chuyển sang tab đó. */
  const toggleDrawerTab = useCallback(
    (tab: DrawerTab) => {
      if (drawerOpen && drawerTab === tab) {
        setDrawerOpen(false);
      } else {
        setDrawerTab(tab);
        setDrawerOpen(true);
      }
    },
    [drawerOpen, drawerTab],
  );

  /** Phím ←/→ (và Home/End) trên thanh tab: chuyển tab và đưa focus theo, như mẫu tab của WAI-ARIA. */
  const handleTabKeyDown = useCallback((e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number;
    if (e.key === 'ArrowRight') next = (index + 1) % DRAWER_TABS.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + DRAWER_TABS.length) % DRAWER_TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = DRAWER_TABS.length - 1;
    else return;
    e.preventDefault();
    const tab = DRAWER_TABS[next];
    setDrawerTab(tab);
    tabRefs.current[tab]?.focus();
  }, []);

  /** Vai trò của mình vừa đổi. Mất quyền chủ dự án thì đóng các hộp chỉ dành cho chủ dự án đang mở. */
  const handleSelfRoleChanged = useCallback(
    (role: ProjectRole) => {
      applyProjectRole(role);
      if (role !== 'OWNER') {
        setInviting(false);
        setSettingsOpen(false);
      }
    },
    [applyProjectRole],
  );

  const { roomJoinSeq } = useBoardRealtime({
    projectId,
    ready: board !== null,
    partial: boardPartial,
    loading,
    applyUpdate,
    reload,
    // Bị chủ dự án xóa khỏi dự án trong lúc đang xem
    onAccessRevoked: () => navigate('/projects', { replace: true }),
    onLabelDeleted: handleLabelDeleted,
    currentUserId: user?.id,
    onProjectUpdated: applyProjectUpdate,
    onSelfRoleChanged: handleSelfRoleChanged,
    onMembersChanged: () => setMembersVersion((v) => v + 1),
    onTaskDeleted: setDeletedTaskId,
  });

  // ---------- Phím tắt của trang bảng ----------
  // Chỉ phím một chữ, KHÔNG dùng Space/Enter (dnd-kit dùng để nhấc/thả thẻ). useHotkey tự im khi đang gõ, đang ghép chữ
  // tiếng Việt, có Modal/menu/bảng lệnh mở hoặc đang kéo thẻ. Khai báo trước các `return` sớm bên dưới (quy tắc hook).
  const filtersRef = useRef<BoardFiltersHandle>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const switchView = useCallback(
    (next: BoardView) => {
      // Đang chạy thao tác hàng loạt thì khóa đổi view (giống ViewSwitcher); view không có trong VIEWS thì bỏ qua
      if (bulkBusy || !VIEWS.includes(next) || next === view) return;
      setView(next);
    },
    [bulkBusy, view, setView],
  );
  useHotkey('/', (e) => {
    // Chặn ký tự "/" lọt vào ô tìm kiếm vừa được focus
    if (!filtersRef.current) return;
    e.preventDefault();
    filtersRef.current.focusSearch();
  });
  useHotkey('b', () => switchView('board'));
  useHotkey('l', () => switchView('list'));
  useHotkey('c', () => switchView('calendar'));
  useHotkey('?', () => setShortcutsOpen(true));

  const handleCreateTask = useCallback(
    async (columnId: string, title: string) => {
      const task = await createTask(columnId, title);
      if (boardPartial) setNotice('Đã tạo thẻ. Thẻ có thể đang bị bộ lọc ẩn.');
      return task;
    },
    [createTask, boardPartial],
  );

  if (error instanceof ApiError && error.code === 'NOT_FOUND') {
    return (
      <div className={styles.message}>
        <h1 className={styles.messageTitle}>Dự án không tồn tại hoặc bạn không có quyền</h1>
        <p className={styles.muted}>Có thể dự án đã bị xóa, hoặc bạn không còn là thành viên.</p>
        <Link to="/projects" className={styles.backButton}>
          ← Về Dự án của tôi
        </Link>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.message}>
        <ErrorMessage>Không tải được bảng. {getErrorMessage(error)}</ErrorMessage>
        <div className={styles.messageActions}>
          <Button variant="secondary" onClick={retry}>
            Thử lại
          </Button>
          <Link to="/projects">← Về Dự án của tôi</Link>
        </div>
      </div>
    );
  }

  if (!project || !board) {
    return (
      <div className={styles.center}>
        <Spinner size="lg" label="Đang tải bảng" />
      </div>
    );
  }

  const isOwner = project.role === 'OWNER';

  return (
    <div className={styles.page} data-fill-viewport>
      <div className={styles.toolbar}>
        <Link to="/projects" className={styles.back} aria-label="Về Dự án của tôi" title="Về Dự án của tôi">
          ←
        </Link>
        <h1 className={styles.title}>{project.name}</h1>
        <span className={`${styles.role} ${isOwner ? styles.owner : ''}`}>{isOwner ? 'Chủ dự án' : 'Thành viên'}</span>
        {loading && <Spinner size="sm" label="Đang tải lại" />}
        <div className={styles.actions}>
          {/* Tablet/Desktop (>= 641px): OWNER gom Mời / Cài đặt / Nhãn vào menu "Quản lý ▾" để cả OWNER và MEMBER
              đều chỉ còn 5 nút, không phình 3 hàng ở 641–768px và không ép tên dự án ở 1025px.
              Điện thoại (<= 640px): giữ nút trực tiếp gọn (4 nút OWNER / 3 nút MEMBER; Mời nằm đầu panel Thành viên). */}
          {isMobile ? (
            <>
              {isOwner && (
                <Button variant="secondary" onClick={() => setSettingsOpen(true)}>
                  Cài đặt
                </Button>
              )}
              <Button variant="secondary" onClick={() => setManagingLabels(true)}>
                Nhãn
              </Button>
              <Button variant="secondary" onClick={() => setStatsOpen(true)}>
                Thống kê
              </Button>
              <Button
                variant={drawerOpen ? 'primary' : 'secondary'}
                onClick={() => setDrawerOpen((v) => !v)}
                aria-expanded={drawerOpen}
                aria-controls={drawerId}
              >
                Bảng phụ
              </Button>
            </>
          ) : (
            <>
              {isOwner ? (
                <DropdownMenu
                  trigger="Quản lý ▾"
                  label="Quản lý dự án"
                  className={styles.manageTrigger}
                  items={[
                    { label: 'Mời thành viên', onSelect: () => setInviting(true) },
                    { label: 'Cài đặt dự án', onSelect: () => setSettingsOpen(true) },
                    { label: 'Nhãn', onSelect: () => setManagingLabels(true) },
                  ]}
                />
              ) : (
                <Button variant="secondary" onClick={() => setManagingLabels(true)}>
                  Nhãn
                </Button>
              )}
              <Button variant="secondary" onClick={() => setStatsOpen(true)}>
                Thống kê
              </Button>
              {/* Thứ tự nút trên thanh (Trò chuyện cuối) khác thứ tự tab trong khung phụ */}
              {TOOLBAR_TAB_ORDER.map((tab) => (
                <Button
                  key={tab}
                  variant={drawerOpen && drawerTab === tab ? 'primary' : 'secondary'}
                  onClick={() => toggleDrawerTab(tab)}
                  aria-expanded={drawerOpen && drawerTab === tab}
                  aria-controls={drawerId}
                >
                  {DRAWER_TAB_LABEL[tab]}
                </Button>
              ))}
            </>
          )}
        </div>
      </div>

      <BoardFilters
        ref={filtersRef}
        filter={filter}
        searchText={qInput}
        onSearchTextChange={setQInput}
        onChange={handleFilterChange}
        onClear={handleClearFilter}
        labels={board.labels}
        cardCount={board.columns.reduce((sum, c) => sum + c.tasks.length, 0)}
        loading={loading}
        error={filterError}
        onRetry={reload}
        notice={notice}
        members={members}
        trailing={<ViewSwitcher views={VIEWS} view={view} onChange={setView} disabled={bulkBusy} />}
      />

      <div className={styles.body}>
        <div className={styles.boardArea}>
          {view === 'calendar' ? (
            <CalendarView
              board={board}
              month={month}
              onMonthChange={setMonth}
              onOpenTask={openTask}
              onSetDueDate={(task, dueDate) => quickEdit(task, { kind: 'dueDate', dueDate })}
              savingTaskIds={savingTaskIds}
              filtered={boardPartial}
              agenda={isMobile}
            />
          ) : view === 'list' ? (
            <BulkTaskList
              board={board}
              sort={sort}
              onSortChange={setSort}
              onOpenTask={openTask}
              savingTaskIds={savingTaskIds}
              members={members}
              actions={{ getLatestTask, moveTaskToEnd, patchTaskOptimistic, deleteTask, reload, boardPartial }}
              onBusyChange={setBulkBusy}
            />
          ) : (
            <Board
              board={board}
              savingTaskIds={savingTaskIds}
              savingColumnIds={savingColumnIds}
              taskDragDisabled={boardPartial}
              collapsedColumnIds={collapsedIds}
              onToggleCollapse={toggleCollapsed}
              onMoveTask={handleMoveTask}
              onMoveColumn={handleMoveColumn}
              onCreateColumn={createColumn}
              onRename={renameColumn}
              onSetDone={setColumnDone}
              onDelete={deleteColumn}
              onCreateTask={handleCreateTask}
              onOpenTask={openTask}
              onQuickEdit={quickEdit}
              members={members}
            />
          )}
        </div>

        {/* Khung phụ: đầu cố định (thanh tab + nút ×), thân cuộn. Các panel luôn mount, chỉ ẩn bằng `hidden`. */}
        <aside id={drawerId} className={styles.drawer} hidden={!drawerOpen} aria-label="Khung phụ của dự án">
          <div className={styles.drawerHeader}>
            <div className={styles.tabs} role="tablist" aria-label="Bảng phụ">
              {DRAWER_TABS.map((tab, index) => (
                <button
                  key={tab}
                  ref={(el) => {
                    tabRefs.current[tab] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`${drawerId}-tab-${tab}`}
                  className={styles.tab}
                  aria-selected={drawerTab === tab}
                  aria-controls={`${drawerId}-panel-${tab}`}
                  tabIndex={drawerTab === tab ? 0 : -1}
                  onClick={() => setDrawerTab(tab)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                >
                  {DRAWER_TAB_LABEL[tab]}
                </button>
              ))}
            </div>
            <button type="button" className={styles.drawerClose} onClick={() => setDrawerOpen(false)} aria-label="Đóng khung phụ">
              ×
            </button>
          </div>
          <div className={styles.drawerBody}>
            <div role="tabpanel" id={`${drawerId}-panel-chat`} aria-labelledby={`${drawerId}-tab-chat`} hidden={drawerTab !== 'chat'}>
              {/* key theo dự án: đổi dự án là dựng lại khung chat, không còn tin nhắn / người online của dự án cũ */}
              <ChatPanel key={projectId} projectId={projectId} />
            </div>
            <div role="tabpanel" id={`${drawerId}-panel-members`} aria-labelledby={`${drawerId}-tab-members`} hidden={drawerTab !== 'members'}>
              <MembersPanel
                key={projectId}
                projectId={projectId}
                currentUserId={user?.id}
                isOwner={isOwner}
                active={drawerOpen && drawerTab === 'members'}
                roomJoinSeq={roomJoinSeq}
                onInvite={() => setInviting(true)}
                onSelfRoleChanged={handleSelfRoleChanged}
                onLeft={() => navigate('/projects', { replace: true })}
              />
            </div>
            <div role="tabpanel" id={`${drawerId}-panel-activity`} aria-labelledby={`${drawerId}-tab-activity`} hidden={drawerTab !== 'activity'}>
              <ActivityFeed
                key={projectId}
                projectId={projectId}
                active={drawerOpen && drawerTab === 'activity'}
                roomJoinSeq={roomJoinSeq}
                resolveTaskTitle={resolveTaskTitle}
                onOpenTask={openTaskById}
              />
            </div>
          </div>
        </aside>
      </div>

      {shortcutsOpen && <ShortcutsHelpModal onClose={() => setShortcutsOpen(false)} />}

      {inviting && isOwner && <InviteMemberDialog projectId={projectId} onClose={() => setInviting(false)} />}

      {settingsOpen && isOwner && (
        <ProjectSettingsModal
          project={project}
          onSaved={applyProjectUpdate}
          // Xóa xong: sự kiện project:deleted cũng đưa về đây; navigate hai lần cùng đích là vô hại
          onDeleted={() => navigate('/projects', { replace: true })}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {managingLabels && (
        <LabelManager
          labels={board.labels}
          columns={board.columns}
          partial={boardPartial}
          onCreate={createLabel}
          onUpdate={updateLabel}
          onDelete={handleDeleteLabel}
          onClose={() => setManagingLabels(false)}
        />
      )}

      {statsOpen && (
        <ProjectStatsModal
          projectId={projectId}
          projectName={project.name}
          boardPartial={boardPartial}
          onClose={() => setStatsOpen(false)}
        />
      )}

      {openTaskId && (
        <TaskDetail
          // key: đổi sang thẻ khác thì dựng lại từ đầu (bỏ bản nháp, trạng thái tải của thẻ cũ)
          key={openTaskId}
          projectId={projectId}
          taskId={openTaskId}
          task={findTask(board, openTaskId)}
          columns={board.columns}
          labels={board.labels}
          onRefresh={refreshTask}
          onGone={forgetTask}
          onCreateLabel={createLabel}
          onSave={updateTask}
          onMove={moveTaskToEnd}
          onDelete={deleteTask}
          onClose={closeTask}
          isOwner={isOwner}
          roomJoinSeq={roomJoinSeq}
          members={members}
          deletedElsewhere={deletedTaskId === openTaskId}
        />
      )}

      <QuickEditToast toast={quickEditToast} onOpenTask={openTaskById} onDismiss={dismissQuickEditToast} />

      {/* Video calling for this project */}
      <VideoCallPanel key={projectId} projectId={projectId} />

      {moveError && (
        <div className={styles.toast} role="alert">
          <span>{moveError}</span>
          <button type="button" className={styles.toastClose} onClick={() => setMoveError(null)} aria-label="Đóng thông báo">
            ×
          </button>
        </div>
      )}
    </div>
  );
}
