
import { randomUUID } from 'node:crypto';
import { Server, type Socket } from 'socket.io';

import { projectRoom } from './events';

type CallStatus = 'ringing' | 'active';

type Call = {
  id: string;
  projectId: string;
  callerId: string;
  calleeId: string;
  status: CallStatus;
  timeout: ReturnType<typeof setTimeout>;
};

type InvitePayload = {
  projectId?: string;
  targetUserId?: string;
};

type CallPayload = {
  callId?: string;
};

type DescriptionPayload = CallPayload & {
  description?: {
    type?: string;
    sdp?: string;
  };
};

type IcePayload = CallPayload & {
  candidate?: unknown;
};

const RING_TIMEOUT_MS = 30_000;
const MAX_SIGNAL_SIZE = 65_536;

export function registerCallSignaling(io: Server) {
  const calls = new Map<string, Call>();

  // Kiểm tra socket có đang tham gia cuộc gọi nào không
  const isBusy = (socketId: string) =>
    Array.from(calls.values()).some(
      (call) => call.callerId === socketId || call.calleeId === socketId,
    );

  // Kết thúc cuộc gọi và giải phóng trạng thái
  function endCall(call: Call, reason: string) {
    if (!calls.has(call.id)) return;

    calls.delete(call.id);
    clearTimeout(call.timeout);

    io.to(call.callerId).emit('call:ended', {
      callId: call.id,
      reason,
    });

    io.to(call.calleeId).emit('call:ended', {
      callId: call.id,
      reason,
    });
  }

  // Xác định socket có phải một trong hai người gọi không
  function getCall(socket: Socket, callId: unknown) {
    if (typeof callId !== 'string') return null;

    const call = calls.get(callId);
    if (!call) return null;

    if (call.callerId !== socket.id && call.calleeId !== socket.id) {
      return null;
    }

    if (!socket.rooms.has(projectRoom(call.projectId))) {
      endCall(call, 'access_lost');
      return null;
    }

    return call;
  }

  // Chuyển signaling tới đầu bên kia
  function relay(socket: Socket, call: Call, event: string, payload: unknown) {
    const receiverId = call.callerId === socket.id ? call.calleeId : call.callerId;
    const receiver = io.sockets.sockets.get(receiverId);

    if (!receiver?.connected || !receiver.rooms.has(projectRoom(call.projectId))) {
      endCall(call, 'peer_unavailable');
      return;
    }

    receiver.emit(event, {
      callId: call.id,
      ...((typeof payload === 'object' && payload !== null ? payload : {}) as object),
    });
  }

  // Kiểm tra giới hạn dữ liệu signaling
  function validSignal(value: unknown) {
    try {
      return JSON.stringify(value).length <= MAX_SIGNAL_SIZE;
    } catch {
      return false;
    }
  }

  io.on('connection', (socket) => {
    const userId = String(socket.data.userId);
    const userName = String(socket.data.userName);

    // Gửi lời mời gọi video tới một thành viên
    socket.on('call:invite', (payload: InvitePayload) => {
      const projectId = payload?.projectId;
      const targetUserId = payload?.targetUserId;

      if (
        typeof projectId !== 'string' ||
        !projectId.trim() ||
        typeof targetUserId !== 'string' ||
        !targetUserId.trim() ||
        targetUserId === userId
      ) {
        socket.emit('call:error', { message: 'Yêu cầu gọi không hợp lệ.' });
        return;
      }

      const room = projectRoom(projectId);

      if (!socket.rooms.has(room)) {
        socket.emit('call:error', { message: 'Bạn không có quyền gọi trong dự án.' });
        return;
      }

      if (isBusy(socket.id)) {
        socket.emit('call:error', { message: 'Bạn đang có cuộc gọi khác.' });
        return;
      }

      // Chỉ tìm thành viên đang online trong cùng project
      const target = Array.from(io.sockets.sockets.values()).find(
        (peer) =>
          peer.connected &&
          peer.id !== socket.id &&
          peer.data.userId === targetUserId &&
          peer.rooms.has(room) &&
          !isBusy(peer.id),
      );

      if (!target) {
        socket.emit('call:error', {
          message: 'Thành viên đang offline hoặc đang bận.',
        });
        return;
      }

      const callId = randomUUID();

      const call: Call = {
        id: callId,
        projectId,
        callerId: socket.id,
        calleeId: target.id,
        status: 'ringing',
        timeout: setTimeout(() => {
          endCall(call, 'timeout');
        }, RING_TIMEOUT_MS),
      };

      calls.set(callId, call);

      // Báo bên gọi đang chờ trả lời
      socket.emit('call:outgoing', {
        callId,
        projectId,
        targetUserId,
      });

      // Báo cuộc gọi đến cho người nhận
      target.emit('call:incoming', {
        callId,
        projectId,
        fromUserId: userId,
        fromName: userName,
      });
    });

    // Người nhận chấp nhận cuộc gọi
    socket.on('call:accept', (payload: CallPayload) => {
      const call = getCall(socket, payload?.callId);

      if (!call || call.calleeId !== socket.id || call.status !== 'ringing') return;

      call.status = 'active';
      clearTimeout(call.timeout);

      relay(socket, call, 'call:accepted', {});
    });

    // Người nhận từ chối cuộc gọi
    socket.on('call:reject', (payload: CallPayload) => {
      const call = getCall(socket, payload?.callId);

      if (!call || call.calleeId !== socket.id || call.status !== 'ringing') return;

      endCall(call, 'rejected');
    });

    // Chuyển SDP Offer từ người gọi
    socket.on('call:offer', (payload: DescriptionPayload) => {
      const call = getCall(socket, payload?.callId);

      if (!call || call.status !== 'active' || call.callerId !== socket.id) return;

      if (
        payload.description?.type !== 'offer' ||
        typeof payload.description.sdp !== 'string' ||
        !validSignal(payload.description)
      ) {
        return;
      }

      relay(socket, call, 'call:offer', {
        description: payload.description,
      });
    });

    // Chuyển SDP Answer từ người nhận
    socket.on('call:answer', (payload: DescriptionPayload) => {
      const call = getCall(socket, payload?.callId);

      if (!call || call.status !== 'active' || call.calleeId !== socket.id) return;

      if (
        payload.description?.type !== 'answer' ||
        typeof payload.description.sdp !== 'string' ||
        !validSignal(payload.description)
      ) {
        return;
      }

      relay(socket, call, 'call:answer', {
        description: payload.description,
      });
    });

    // Chuyển ICE Candidate giữa hai người
    socket.on('call:ice', (payload: IcePayload) => {
      const call = getCall(socket, payload?.callId);

      if (!call || call.status !== 'active') return;
      if (!payload.candidate || typeof payload.candidate !== 'object') return;
      if (!validSignal(payload.candidate)) return;

      relay(socket, call, 'call:ice', {
        candidate: payload.candidate,
      });
    });

    // Một trong hai người kết thúc cuộc gọi
    socket.on('call:hangup', (payload: CallPayload) => {
      const call = getCall(socket, payload?.callId);

      if (call) {
        endCall(call, 'hangup');
      }
    });

    // Tự kết thúc cuộc gọi khi socket ngắt kết nối
    socket.on('disconnecting', () => {
      for (const call of calls.values()) {
        if (call.callerId === socket.id || call.calleeId === socket.id) {
          endCall(call, 'disconnected');
        }
      }
    });
  });

  // Dùng khi thành viên bị thu hồi quyền dự án
  function revokeCalls(projectId: string, userId?: string) {
    for (const call of calls.values()) {
      if (call.projectId !== projectId) continue;

      const caller = io.sockets.sockets.get(call.callerId);
      const callee = io.sockets.sockets.get(call.calleeId);

      if (
        !userId ||
        caller?.data.userId === userId ||
        callee?.data.userId === userId
      ) {
        endCall(call, 'access_revoked');
      }
    }
  }

  return { revokeCalls };
}
