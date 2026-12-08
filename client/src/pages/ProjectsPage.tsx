/*
 * Trang Dự án của tôi.
 *
 * Luồng tải danh sách:
 *   - Ô tìm kiếm cập nhật `query` ngay khi gõ; `useDebounce` chờ 300ms ngừng gõ mới đổi `debouncedQuery`.
 *   - Mỗi khi `debouncedQuery` (hoặc `reloadKey` khi bấm Thử lại) đổi → gọi GET /projects?q=...
 *     Request cũ bị hủy bằng AbortController, nên kết quả về muộn của lần gõ trước không ghi đè lần sau.
 *   - "Đang tải" không lưu thành state riêng mà suy ra: kết quả đang có thuộc về request nào (`result.key`)
 *     khác với request hiện tại (`requestKey`) nghĩa là đang chờ. Trong lúc chờ vẫn giữ danh sách cũ (làm mờ)
 *     để trang không bị nhảy mỗi lần gõ.
 *
 * Ghim dự án (usePinnedProjects): danh sách trả về được chia hai nhóm "Đã ghim" và "Tất cả" ngay ở client, giữ nguyên thứ tự
 * server trả trong mỗi nhóm (ổn định). Vì chia sau khi tìm kiếm, dự án đã ghim vẫn xếp trước trong kết quả tìm.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getErrorMessage } from '../api/client';
import { listProjects } from '../api/projects';
import { Button } from '../components/common/Button';
import { ErrorMessage } from '../components/common/ErrorMessage';
import { Spinner } from '../components/common/Spinner';
import { TextField } from '../components/common/TextField';
import { InvitationsPanel } from '../components/invitations/InvitationsPanel';
import { PageContainer } from '../components/layout/AppLayout';
import { CreateProjectModal } from '../components/project/CreateProjectModal';
import { DueReminderBanner } from '../components/project/DueReminderBanner';
import { ProjectCard } from '../components/project/ProjectCard';
import { useAuth } from '../hooks/useAuth';
import { useDebounce } from '../hooks/useDebounce';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { usePinnedProjects } from '../hooks/usePinnedProjects';
import type { ProjectSummary } from '../types';
import styles from './ProjectsPage.module.css';

type Result = { key: string; items: ProjectSummary[]; error?: undefined } | { key: string; items?: undefined; error: string };

export function ProjectsPage() {
  useDocumentTitle('Dự án của tôi');
  const { user } = useAuth();
  const { pinnedIds, togglePin, pruneMissing } = usePinnedProjects(user?.id ?? '');
  // Ghim/bỏ ghim làm thẻ chuyển sang nhóm khác nên React dựng lại nút và mất focus. Nhớ dự án vừa bấm để trả focus lại
  // (người dùng bàn phím không bị đẩy về đầu trang).
  const pinFocusId = useRef<string | null>(null);
  function handleTogglePin(projectId: string) {
    pinFocusId.current = projectId;
    togglePin(projectId);
  }
  useEffect(() => {
    if (!pinFocusId.current) return;
    document.querySelector<HTMLButtonElement>(`[data-pin-for="${pinFocusId.current}"]`)?.focus();
    pinFocusId.current = null;
  }, [pinnedIds]);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query.trim(), 300);
  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  // Giữ danh sách thành công gần nhất để hiển thị trong lúc tải lần tiếp theo
  const [lastItems, setLastItems] = useState<ProjectSummary[] | null>(null);
  const [creating, setCreating] = useState(false);
  // Bảng lệnh Ctrl+K đi tới /projects?new=1 để mở hộp tạo dự án: mở hộp rồi xóa query khỏi URL (tải lại trang không mở lại)
  const [searchParams, setSearchParams] = useSearchParams();
  const wantsCreate = searchParams.get('new') === '1';
  if (wantsCreate && !creating) setCreating(true);
  useEffect(() => {
    if (!wantsCreate) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('new');
        return next;
      },
      { replace: true },
    );
  }, [wantsCreate, setSearchParams]);

  const requestKey = `${debouncedQuery}#${reloadKey}`;

  useEffect(() => {
    const controller = new AbortController();
    listProjects({ q: debouncedQuery, signal: controller.signal })
      .then((items) => {
        setResult({ key: requestKey, items });
        setLastItems(items);
        // Chỉ dọn ghim khi đang xem danh sách đầy đủ; đang tìm kiếm thì danh sách đã bị lọc, dọn sẽ xóa nhầm
        if (debouncedQuery === '') pruneMissing(items.map((p) => p.id));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setResult({ key: requestKey, error: getErrorMessage(err) });
      });
    return () => controller.abort();
  }, [debouncedQuery, requestKey, pruneMissing]);

  const loading = result?.key !== requestKey;
  const error = !loading ? result?.error : undefined;
  const items = !loading && result?.items ? result.items : lastItems;
  const searching = debouncedQuery !== '';

  const reload = () => setReloadKey((k) => k + 1);

  function renderList() {
    // Lần đầu vào trang, chưa có gì để hiện
    if (loading && !items) {
      return (
        <div className={styles.center}>
          <Spinner size="lg" label="Đang tải danh sách dự án" />
        </div>
      );
    }
    if (error) {
      return (
        <div className={styles.errorBox}>
          <ErrorMessage>Không tải được danh sách dự án. {error}</ErrorMessage>
          <Button variant="secondary" onClick={reload}>
            Thử lại
          </Button>
        </div>
      );
    }
    if (!items || items.length === 0) {
      return searching ? (
        <div className={styles.empty}>
          <p>
            Không có dự án nào có tên chứa “<strong>{debouncedQuery}</strong>”.
          </p>
          <Button variant="secondary" onClick={() => setQuery('')}>
            Xóa tìm kiếm
          </Button>
        </div>
      ) : (
        <div className={styles.empty}>
          <p>Bạn chưa tham gia dự án nào.</p>
          <p className={styles.muted}>Tạo dự án mới, hoặc chờ lời mời từ chủ dự án khác.</p>
          <Button onClick={() => setCreating(true)}>Tạo dự án đầu tiên</Button>
        </div>
      );
    }
    const pinnedItems = items.filter((p) => pinnedIds.includes(p.id));
    const otherItems = items.filter((p) => !pinnedIds.includes(p.id));
    const renderGrid = (list: ProjectSummary[], labelledBy?: string) => (
      <ul className={`${styles.grid} ${loading ? styles.stale : ''}`} aria-busy={loading} aria-labelledby={labelledBy}>
        {list.map((project) => (
          <li key={project.id}>
            <ProjectCard project={project} pinned={pinnedIds.includes(project.id)} onTogglePin={handleTogglePin} />
          </li>
        ))}
      </ul>
    );

    // Chưa ghim gì: hiện một lưới như cũ, không thêm tiêu đề nhóm
    if (pinnedItems.length === 0) return renderGrid(items);
    return (
      <>
        <section className={styles.group}>
          <h2 id="pinned-heading" className={styles.groupTitle}>
            Đã ghim
            <span className={styles.groupNote}>Chỉ lưu trên trình duyệt này</span>
          </h2>
          {renderGrid(pinnedItems, 'pinned-heading')}
        </section>
        {otherItems.length > 0 && (
          <section className={styles.group}>
            <h2 id="others-heading" className={styles.groupTitle}>
              Tất cả
            </h2>
            {renderGrid(otherItems, 'others-heading')}
          </section>
        )}
      </>
    );
  }

  return (
    <PageContainer>
      <div className={styles.page}>
        <DueReminderBanner />
        <div className={styles.titleRow}>
          <h1>Dự án của tôi</h1>
          <Button onClick={() => setCreating(true)}>+ Tạo dự án</Button>
        </div>

        <div className={styles.toolbar}>
          <TextField
            label="Tìm dự án"
            className={styles.search}
            type="search"
            name="q"
            placeholder="Nhập tên dự án…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={100}
            autoComplete="off"
          />
          {loading && items && (
            <span className={styles.inlineLoading}>
              <Spinner size="sm" /> Đang tìm…
            </span>
          )}
        </div>

        <InvitationsPanel onAccepted={reload} />

        {renderList()}
      </div>

      {creating && (
        <CreateProjectModal
          onClose={() => setCreating(false)}
          // notice (nếu có): dự án đã tạo nhưng dựng mẫu lỗi giữa chừng; BoardPage đọc từ location.state rồi xóa
          onCreated={(project, notice) => navigate(`/projects/${project.id}`, notice ? { state: { notice } } : undefined)}
        />
      )}
    </PageContainer>
  );
}
