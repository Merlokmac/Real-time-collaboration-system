/*
 * Danh sách thành viên + lời mời đang chờ của MỘT dự án, và các thao tác quản lý (xóa, chuyển quyền, rời, hủy lời mời).
 * Dùng trong MembersPanel (được key theo projectId nên đổi dự án là dựng lại hook từ đầu).
 *
 * Thành viên:
 *   - Tải khi mount, và tải lại khi socket `connect` hoặc `roomJoinSeq` tăng (có thể đã lỡ sự kiện lúc chưa vào phòng).
 *   - Sự kiện member:joined / member:removed / member:role_changed áp trực tiếp bằng hàm thuần trong utils/memberState.
 *   - Race: một request đang bay mà có sự kiện đến thì ảnh chụp của server có thể cũ hơn sự kiện. Mỗi sự kiện nên được
 *     GHI LẠI (`memberOpsRef`) và phát lại lên ảnh chụp khi request về, thay vì ghi đè mất. Mỗi request có
 *     AbortController + số thứ tự (`membersSeqRef`): request cũ về muộn bị bỏ.
 *
 * Lời mời đang chờ (chỉ CHỦ DỰ ÁN; MEMBER không bao giờ gọi GET /invitations, server trả 403):
 *   - Server KHÔNG báo cho chủ dự án khi lời mời bị từ chối hoặc hết hạn (ghi ở docs/backend-issues.md mục 10), nên phải
 *     tải lại ở những lúc dễ cũ: mở tab Thành viên (`active` false → true), quay lại tab trình duyệt (`visibilitychange`,
 *     throttle 3 giây), kết nối lại / vào phòng lại, và khi có log `invitation.sent` / `invitation.canceled`.
 *     Chấp nhận thì có member:joined nên gỡ ngay theo người được mời (`removeInvitationByInvitee`).
 *   - Lời mời hết hạn được lọc lúc hiển thị (`filterActiveInvitations`), `now` cập nhật mỗi 30 giây.
 *   - `canceledIds`: lời mời mình vừa hủy. Response của request đã bay từ trước lúc hủy có thể còn mục đó, nên lọc ra
 *     (`mergeInvitations`) để nó không "sống lại".
 *
 * Mất quyền chủ dự án (isOwner true → false, vì member:role_changed về trước phản hồi chuyển quyền, hoặc chuyển quyền ở
 * tab khác): hủy request lời mời đang bay, xóa danh sách lời mời, dọn busyIds. false → true thì tự tải lời mời.
 *
 * Lỗi thao tác:
 *   - 403: mình không còn là chủ dự án → báo, tải lại thành viên, đọc dòng của mình và báo `onSelfRoleChanged`.
 *   - 404 khi hủy lời mời: lời mời đã được trả lời / hết hạn → gỡ mục và báo.
 *   - 404 khi xóa thành viên: người đó đã không còn trong dự án → gỡ khỏi danh sách (coi như xóa xong).
 *   - Lỗi khác ném ra cho hộp xác nhận hiển thị (giữ hộp mở để thử lại).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import type { Invitation } from '../api/invitations';
import { leaveProject, listMembers, removeMember, transferOwnership } from '../api/members';
import { cancelProjectInvitation, listProjectInvitations } from '../api/projectInvitations';
import { socket } from '../realtime/socket';
import type { ProjectMember, ProjectRole, User } from '../types';
import {
  applyMemberJoined,
  applyMemberRemoved,
  applyMemberRoleChanged,
  filterActiveInvitations,
  mergeInvitations,
  removeInvitationByInvitee,
  sortMembers,
} from '../utils/memberState';

/** Chờ tối thiểu giữa hai lần tải lời mời do quay lại tab trình duyệt */
const VISIBILITY_THROTTLE_MS = 3000;
/** Lời mời hết hạn ngay trong lúc đang xem thì biến mất trong chừng này ms */
const NOW_TICK_MS = 30_000;

export const NOT_OWNER_MESSAGE = 'Bạn không còn là chủ dự án.';
export const INVITATION_GONE_MESSAGE = 'Lời mời đã được trả lời hoặc hết hạn.';

type MemberOp = (items: ProjectMember[]) => ProjectMember[];
type InvitationOp = (items: Invitation[]) => Invitation[];

interface MemberJoinedPayload {
  projectId: string;
  user: User;
  role: ProjectRole;
}
interface MemberRemovedPayload {
  projectId: string;
  userId: string;
}
interface MemberRoleChangedPayload {
  projectId: string;
  changes: { userId: string; role: ProjectRole }[];
}
/** Chỉ đọc hai trường cần dùng của log hoạt động */
interface ActivityPayload {
  projectId?: string;
  action?: string;
}

const EMPTY_SET: ReadonlySet<string> = new Set();

interface UseProjectMembersOptions {
  projectId: string;
  currentUserId?: string;
  /** Mình là chủ dự án (theo project.role của trang bảng) */
  isOwner: boolean;
  /** Tab Thành viên đang hiện: lời mời tải lại mỗi lần tab này mở */
  active: boolean;
  /** Tăng mỗi khi socket vừa vào xong phòng dự án (useBoardRealtime) */
  roomJoinSeq: number;
  /** Vai trò của MÌNH đã đổi (sau khi chuyển quyền, hoặc phát hiện qua lỗi 403) */
  onSelfRoleChanged?: (role: ProjectRole) => void;
  /** Mình đã rời dự án xong: trang đưa về Dự án của tôi */
  onLeft?: () => void;
}

export interface ProjectMembersApi {
  /** null = chưa tải xong lần đầu (các lần tải lại sau đó giữ danh sách cũ, không nháy) */
  members: ProjectMember[] | null;
  membersLoading: boolean;
  membersError: unknown | null;
  reloadMembers: () => void;
  /** Lời mời đang chờ còn hạn; luôn rỗng nếu mình không phải chủ dự án */
  invitations: Invitation[];
  invitationsLoading: boolean;
  invitationsError: unknown | null;
  reloadInvitations: () => void;
  /** Id (userId / invitationId / 'leave') đang có thao tác chạy: nút tương ứng bị khóa */
  busyIds: ReadonlySet<string>;
  /** Thông báo ngắn sau lỗi 403 / 404 (null = không có) */
  notice: string | null;
  clearNotice: () => void;
  removeMemberById: (userId: string) => Promise<void>;
  transferTo: (userId: string) => Promise<void>;
  leave: () => Promise<void>;
  cancelInvitationById: (invitationId: string) => Promise<void>;
}

export function useProjectMembers({
  projectId,
  currentUserId,
  isOwner,
  active,
  roomJoinSeq,
  onSelfRoleChanged,
  onLeft,
}: UseProjectMembersOptions): ProjectMembersApi {
  // ---------- State ----------
  const [members, setMembers] = useState<ProjectMember[] | null>(null);
  const [membersError, setMembersError] = useState<unknown | null>(null);
  const [rawInvitations, setRawInvitations] = useState<Invitation[]>([]);
  const [invitationsLoaded, setInvitationsLoaded] = useState(false);
  const [invitationsError, setInvitationsError] = useState<unknown | null>(null);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(EMPTY_SET);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Mất quyền chủ dự án: bỏ ngay danh sách lời mời và các thao tác đang khóa nút. Đổi state ngay lúc render là cách React
  // khuyến nghị cho state dẫn xuất từ props (cùng cách dùng ở BoardPage). Việc hủy request nằm ở effect bên dưới.
  const [prevIsOwner, setPrevIsOwner] = useState(isOwner);
  if (prevIsOwner !== isOwner) {
    setPrevIsOwner(isOwner);
    if (!isOwner) {
      setRawInvitations([]);
      setInvitationsLoaded(false);
      setInvitationsError(null);
      setBusyIds(EMPTY_SET);
    }
  }

  // ---------- Giá trị mới nhất cho handler socket (effect không đăng ký lại mỗi lần render) ----------
  const latestRef = useRef({ currentUserId, isOwner, active, onSelfRoleChanged, onLeft });
  useEffect(() => {
    latestRef.current = { currentUserId, isOwner, active, onSelfRoleChanged, onLeft };
  });

  // ---------- Tải thành viên ----------
  const membersAbortRef = useRef<AbortController | null>(null);
  const membersSeqRef = useRef(0);
  const membersInFlightRef = useRef(false);
  /** Sự kiện đến trong lúc request thành viên đang bay, phát lại lên ảnh chụp khi nó về (theo đúng thứ tự đến) */
  const memberOpsRef = useRef<MemberOp[]>([]);

  /** Trả về danh sách đã áp, hoặc undefined nếu request bị hủy / lỗi / đã có request mới hơn. */
  const loadMembers = useCallback(async (): Promise<ProjectMember[] | undefined> => {
    membersAbortRef.current?.abort();
    const controller = new AbortController();
    membersAbortRef.current = controller;
    const seq = ++membersSeqRef.current;
    membersInFlightRef.current = true;
    memberOpsRef.current = [];
    try {
      const items = await listMembers(projectId, { signal: controller.signal });
      if (controller.signal.aborted || seq !== membersSeqRef.current) return undefined;
      // Phát lại sự kiện đã đến trong lúc chờ: ảnh chụp có thể cũ hơn chúng
      const merged = memberOpsRef.current.reduce((acc, op) => op(acc), sortMembers(items));
      memberOpsRef.current = [];
      membersInFlightRef.current = false;
      setMembers(merged);
      setMembersError(null);
      return merged;
    } catch (err) {
      if (controller.signal.aborted || seq !== membersSeqRef.current) return undefined;
      membersInFlightRef.current = false;
      memberOpsRef.current = [];
      setMembersError(err);
      return undefined;
    }
  }, [projectId]);

  /** Áp một sự kiện lên danh sách, và ghi lại nếu đang có request bay (xem đầu file). */
  const applyMemberOp = useCallback((op: MemberOp) => {
    if (membersInFlightRef.current) memberOpsRef.current.push(op);
    setMembers((prev) => (prev ? op(prev) : prev));
  }, []);

  /** Danh sách đầy đủ do một thao tác trả về (chuyển quyền): mới hơn mọi request đang bay nên hủy chúng. */
  const adoptMembers = useCallback((items: ProjectMember[]) => {
    membersAbortRef.current?.abort();
    membersSeqRef.current++;
    membersInFlightRef.current = false;
    memberOpsRef.current = [];
    setMembers(sortMembers(items));
    setMembersError(null);
  }, []);

  // ---------- Tải lời mời ----------
  // loadInvitations (bên dưới) cần đọc lại vai trò khi gặp 403, nhưng syncOwnRole lại dùng loadMembers: gọi qua ref
  const syncOwnRoleRef = useRef<() => Promise<ProjectRole | undefined>>(async () => undefined);
  const invitationsAbortRef = useRef<AbortController | null>(null);
  const invitationsSeqRef = useRef(0);
  const invitationsInFlightRef = useRef(false);
  const invitationOpsRef = useRef<InvitationOp[]>([]);
  const canceledIdsRef = useRef<Set<string>>(new Set());

  const abortInvitations = useCallback(() => {
    invitationsAbortRef.current?.abort();
    invitationsSeqRef.current++;
    invitationsInFlightRef.current = false;
    invitationOpsRef.current = [];
    canceledIdsRef.current = new Set();
  }, []);

  const loadInvitations = useCallback(async () => {
    // Chỉ chủ dự án được gọi: MEMBER nhận 403 và không được bắn request này
    if (!latestRef.current.isOwner) return;
    invitationsAbortRef.current?.abort();
    const controller = new AbortController();
    invitationsAbortRef.current = controller;
    const seq = ++invitationsSeqRef.current;
    invitationsInFlightRef.current = true;
    invitationOpsRef.current = [];
    try {
      const items = await listProjectInvitations(projectId, { signal: controller.signal });
      if (controller.signal.aborted || seq !== invitationsSeqRef.current) return;
      // Bỏ lời mời đã hủy cục bộ, rồi phát lại việc gỡ lời mời của người vừa vào dự án (member:joined đến trong lúc chờ)
      const merged = invitationOpsRef.current.reduce((acc, op) => op(acc), mergeInvitations(items, canceledIdsRef.current));
      invitationOpsRef.current = [];
      invitationsInFlightRef.current = false;
      setRawInvitations(merged);
      setInvitationsError(null);
      setInvitationsLoaded(true);
      setNow(Date.now());
    } catch (err) {
      if (controller.signal.aborted || seq !== invitationsSeqRef.current) return;
      invitationsInFlightRef.current = false;
      invitationOpsRef.current = [];
      // 403: vừa mất quyền chủ dự án mà trang chưa kịp biết. Đọc lại vai trò thay vì hiện lỗi.
      if (err instanceof ApiError && err.status === 403) void syncOwnRoleRef.current();
      else setInvitationsError(err);
    }
  }, [projectId]);

  const applyInvitationOp = useCallback((op: InvitationOp) => {
    if (invitationsInFlightRef.current) invitationOpsRef.current.push(op);
    setRawInvitations((prev) => op(prev));
  }, []);

  // ---------- Đọc lại vai trò của mình (sau lỗi 403) ----------
  const syncOwnRole = useCallback(async () => {
    const items = await loadMembers();
    const me = items?.find((m) => m.userId === latestRef.current.currentUserId);
    if (me) latestRef.current.onSelfRoleChanged?.(me.role);
    return me?.role;
  }, [loadMembers]);
  useEffect(() => {
    syncOwnRoleRef.current = syncOwnRole;
  });

  // ---------- Hiệu ứng tải ----------
  // Lần đầu + khi đổi dự án (cùng một panel được key theo projectId nên thực tế chỉ chạy lúc mount)
  useEffect(() => {
    void loadMembers();
    return () => {
      membersAbortRef.current?.abort();
      membersInFlightRef.current = false;
    };
  }, [loadMembers]);

  // Lời mời: mở tab Thành viên (active false → true), hoặc vừa trở thành chủ dự án thì tự tải; mất quyền thì hủy
  const prevOwnerRef = useRef(isOwner);
  useEffect(() => {
    const becameOwner = isOwner && !prevOwnerRef.current;
    prevOwnerRef.current = isOwner;
    if (!isOwner) {
      abortInvitations();
      return;
    }
    if (active || becameOwner) void loadInvitations();
  }, [isOwner, active, loadInvitations, abortInvitations]);
  useEffect(() => abortInvitations, [abortInvitations]);

  // Vừa vào (hoặc vào lại) phòng dự án: có thể đã lỡ sự kiện. Bỏ qua giá trị lúc mount (lần tải đầu đang chạy).
  const seenJoinSeqRef = useRef(roomJoinSeq);
  useEffect(() => {
    if (seenJoinSeqRef.current === roomJoinSeq) return;
    seenJoinSeqRef.current = roomJoinSeq;
    void loadMembers();
    if (latestRef.current.isOwner && latestRef.current.active) void loadInvitations();
  }, [roomJoinSeq, loadMembers, loadInvitations]);

  // Quay lại tab trình duyệt khi đang xem tab Thành viên: lời mời có thể đã bị từ chối / hết hạn trong lúc đi vắng
  useEffect(() => {
    let lastRun = 0;
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (!latestRef.current.isOwner || !latestRef.current.active) return;
      const t = Date.now();
      if (t - lastRun < VISIBILITY_THROTTLE_MS) return;
      lastRun = t;
      void loadInvitations();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [loadInvitations]);

  // Lời mời hết hạn trong lúc đang xem thì biến mất mà không cần tải lại
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), NOW_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  // ---------- Sự kiện socket ----------
  useEffect(() => {
    const onConnect = () => {
      void loadMembers();
      if (latestRef.current.isOwner && latestRef.current.active) void loadInvitations();
    };
    const onJoined = ({ projectId: pid, user, role }: MemberJoinedPayload) => {
      if (pid !== projectId) return;
      applyMemberOp((items) => applyMemberJoined(items, { user, role }));
      // Người được mời đã chấp nhận: lời mời của họ không còn "đang chờ"
      applyInvitationOp((items) => removeInvitationByInvitee(items, user.id));
    };
    const onRemoved = ({ projectId: pid, userId }: MemberRemovedPayload) => {
      if (pid === projectId) applyMemberOp((items) => applyMemberRemoved(items, userId));
    };
    const onRoleChanged = ({ projectId: pid, changes }: MemberRoleChangedPayload) => {
      if (pid === projectId) applyMemberOp((items) => applyMemberRoleChanged(items, changes));
    };
    const onActivity = (log: ActivityPayload) => {
      if (log?.projectId !== projectId) return;
      if (log.action !== 'invitation.sent' && log.action !== 'invitation.canceled') return;
      if (latestRef.current.isOwner && latestRef.current.active) void loadInvitations();
    };

    socket.on('connect', onConnect);
    socket.on('member:joined', onJoined);
    socket.on('member:removed', onRemoved);
    socket.on('member:role_changed', onRoleChanged);
    socket.on('activity:created', onActivity);
    return () => {
      socket.off('connect', onConnect);
      socket.off('member:joined', onJoined);
      socket.off('member:removed', onRemoved);
      socket.off('member:role_changed', onRoleChanged);
      socket.off('activity:created', onActivity);
    };
  }, [projectId, loadMembers, loadInvitations, applyMemberOp, applyInvitationOp]);

  // ---------- Thao tác ----------

  /** Khóa nút của `id` trong lúc `task` chạy. Cleanup chạy cả khi mất quyền giữa chừng (busyIds đã bị dọn: xóa thừa vô hại). */
  const withBusy = useCallback(async <T>(id: string, task: () => Promise<T>): Promise<T> => {
    setBusyIds((prev) => new Set(prev).add(id));
    try {
      return await task();
    } finally {
      setBusyIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }, []);

  /**
   * 403 từ thao tác của chủ dự án: mình không còn là chủ. Báo, rồi tải lại thành viên để biết vai trò thật của mình
   * (trang bảng cập nhật nút Cài đặt / Mời qua onSelfRoleChanged). Nếu hóa ra vẫn là chủ dự án thì 403 do lý do khác
   * (ví dụ người nhận đã là chủ), hiện đúng message của server.
   */
  const handleForbidden = useCallback(
    async (err: ApiError) => {
      setNotice(NOT_OWNER_MESSAGE);
      const role = await syncOwnRole();
      // Chỉ giữ câu "không còn là chủ" khi xác nhận được mình đang là MEMBER; nếu vẫn là OWNER hoặc tải lại lỗi thì
      // hiện đúng message của server.
      if (role !== 'MEMBER') setNotice(err.message);
    },
    [syncOwnRole],
  );

  const removeMemberById = useCallback(
    (userId: string) =>
      withBusy(userId, async () => {
        try {
          await removeMember(projectId, userId);
        } catch (err) {
          // 404: người đó đã không còn trong dự án (đã rời / bị xóa ở nơi khác) → coi như xóa xong
          if (err instanceof ApiError && err.status === 404) {
            applyMemberOp((items) => applyMemberRemoved(items, userId));
            return;
          }
          if (err instanceof ApiError && err.status === 403) {
            await handleForbidden(err);
            return;
          }
          throw err;
        }
        applyMemberOp((items) => applyMemberRemoved(items, userId));
      }),
    [projectId, withBusy, applyMemberOp, handleForbidden],
  );

  const transferTo = useCallback(
    (userId: string) =>
      withBusy(userId, async () => {
        try {
          const items = await transferOwnership(projectId, userId);
          adoptMembers(items);
          // member:role_changed cũng báo điều này; áp ở đây để không phụ thuộc thứ tự đến của phản hồi và sự kiện
          const me = items.find((m) => m.userId === latestRef.current.currentUserId);
          if (me) latestRef.current.onSelfRoleChanged?.(me.role);
        } catch (err) {
          if (err instanceof ApiError && err.status === 403) {
            await handleForbidden(err);
            return;
          }
          throw err;
        }
      }),
    [projectId, withBusy, adoptMembers, handleForbidden],
  );

  const leave = useCallback(
    () =>
      withBusy('leave', async () => {
        try {
          await leaveProject(projectId);
        } catch (err) {
          // 404: mình đã không còn là thành viên → cũng coi như đã rời
          if (err instanceof ApiError && err.status === 404) {
            latestRef.current.onLeft?.();
            return;
          }
          // 403: có thể vừa nhận quyền chủ trong lúc mất kết nối → đồng bộ lại vai trò để nút giao diện khớp
          if (err instanceof ApiError && err.status === 403) void syncOwnRole();
          throw err;
        }
        latestRef.current.onLeft?.();
      }),
    [projectId, withBusy, syncOwnRole],
  );

  const cancelInvitationById = useCallback(
    (invitationId: string) =>
      withBusy(invitationId, async () => {
        const forget = () => {
          canceledIdsRef.current.add(invitationId);
          applyInvitationOp((items) => items.filter((inv) => inv.id !== invitationId));
        };
        try {
          await cancelProjectInvitation(projectId, invitationId);
          forget();
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            forget();
            setNotice(INVITATION_GONE_MESSAGE);
            return;
          }
          if (err instanceof ApiError && err.status === 403) {
            await handleForbidden(err);
            return;
          }
          throw err;
        }
      }),
    [projectId, withBusy, applyInvitationOp, handleForbidden],
  );

  const clearNotice = useCallback(() => setNotice(null), []);

  const invitations = useMemo(() => (isOwner ? filterActiveInvitations(rawInvitations, now) : []), [isOwner, rawInvitations, now]);

  return {
    members,
    membersLoading: members === null && membersError === null,
    membersError,
    reloadMembers: () => {
      setMembersError(null);
      void loadMembers();
    },
    invitations,
    // Chỉ "đang tải" ở lần tải đầu; tải lại sau đó giữ danh sách cũ trên màn hình cho tới khi có bản mới
    invitationsLoading: isOwner && !invitationsLoaded && invitationsError === null,
    invitationsError,
    reloadInvitations: () => {
      setInvitationsError(null);
      void loadInvitations();
    },
    busyIds,
    notice,
    clearNotice,
    removeMemberById,
    transferTo,
    leave,
    cancelInvitationById,
  };
}
