
import { useCallback, useEffect, useRef, useState } from 'react';

import { socket } from '../realtime/socket';

export type VideoCallStatus =
  | 'idle'
  | 'calling'
  | 'incoming'
  | 'connecting'
  | 'connected';

interface CallSession {
  callId: string;
  role: 'caller' | 'callee';
  peerUserId: string;
  peerName: string;
}

interface IncomingCall {
  callId: string;
  projectId: string;
  fromUserId: string;
  fromName: string;
}

interface OutgoingCall {
  callId: string;
  projectId: string;
  targetUserId: string;
}

interface SignalPayload {
  callId: string;
  description: RTCSessionDescriptionInit;
}

interface IcePayload {
  callId: string;
  candidate: RTCIceCandidateInit;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
];

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Đã xảy ra lỗi khi thiết lập cuộc gọi.';
}

function endReason(reason: string): string | null {
  switch (reason) {
    case 'rejected':
      return 'Người nhận đã từ chối cuộc gọi.';
    case 'timeout':
      return 'Không có người trả lời cuộc gọi.';
    case 'disconnected':
      return 'Người còn lại đã ngắt kết nối.';
    case 'access_revoked':
    case 'access_lost':
      return 'Cuộc gọi kết thúc do thay đổi quyền truy cập.';
    case 'peer_unavailable':
      return 'Không thể kết nối với người còn lại.';
    default:
      return null;
  }
}

export function useVideoCall(projectId: string) {
  const [status, setStatus] = useState<VideoCallStatus>('idle');
  const [peerName, setPeerName] = useState('');
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const sessionRef = useRef<CallSession | null>(null);
  const pendingInviteRef = useRef<{
    userId: string;
    name: string;
  } | null>(null);

  const cancelPendingRef = useRef(false);
  const acceptingRef = useRef(false);

  const peerRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  // Dọn tài nguyên và kết thúc cuộc gọi
  const closeCall = useCallback(
    (message: string | null = null, notifyServer = false) => {
      const callId = sessionRef.current?.callId;

      if (
        notifyServer &&
        !callId &&
        pendingInviteRef.current
      ) {
        cancelPendingRef.current = true;
      }

      if (notifyServer && callId && socket.connected) {
        socket.emit('call:hangup', { callId });
      }

      sessionRef.current = null;
      pendingInviteRef.current = null;
      acceptingRef.current = false;
      pendingIceRef.current = [];

      const peer = peerRef.current;
      peerRef.current = null;

      if (peer) {
        peer.ontrack = null;
        peer.onicecandidate = null;
        peer.onconnectionstatechange = null;
        peer.close();
      }

      const stream = localStreamRef.current;
      localStreamRef.current = null;

      stream?.getTracks().forEach((track) => track.stop());

      setLocalStream(null);
      setRemoteStream(null);
      setMicrophoneEnabled(true);
      setCameraEnabled(true);
      setPeerName('');
      setStatus('idle');
      setError(message);
    },
    [],
  );

  // Chuẩn bị camera, micro và WebRTC PeerConnection
  const preparePeer = useCallback(
    async (callId: string): Promise<RTCPeerConnection> => {
      if (peerRef.current) return peerRef.current;

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          'Trình duyệt không hỗ trợ camera hoặc trang chưa sử dụng HTTPS.',
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });

      // Nếu cuộc gọi đã bị hủy lúc đang xin quyền camera
      if (sessionRef.current?.callId !== callId) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error('Cuộc gọi đã kết thúc.');
      }

      let peer: RTCPeerConnection;

      try {
        peer = new RTCPeerConnection({
          iceServers: ICE_SERVERS,
        });
      } catch (err) {
        stream.getTracks().forEach((track) => track.stop());
        throw err;
      }

      peerRef.current = peer;
      localStreamRef.current = stream;

      setLocalStream(stream);
      setMicrophoneEnabled(true);
      setCameraEnabled(true);

      // Đưa audio/video vào kết nối WebRTC
      stream.getTracks().forEach((track) => {
        peer.addTrack(track, stream);
      });

      // Nhận audio/video từ phía bên kia
      peer.ontrack = (event) => {
        if (sessionRef.current?.callId !== callId) return;

        const incoming =
          event.streams[0] ?? new MediaStream([event.track]);

        setRemoteStream(incoming);
      };

      // Gửi ICE Candidate qua Socket.IO
      peer.onicecandidate = (event) => {
        if (
          !event.candidate ||
          sessionRef.current?.callId !== callId
        ) {
          return;
        }

        socket.emit('call:ice', {
          callId,
          candidate: event.candidate.toJSON(),
        });
      };

      // Theo dõi trạng thái kết nối thực tế
      peer.onconnectionstatechange = () => {
        if (sessionRef.current?.callId !== callId) return;

        if (peer.connectionState === 'connected') {
          setStatus('connected');
        } else if (peer.connectionState === 'disconnected') {
          setStatus('connecting');
        } else if (peer.connectionState === 'failed') {
          closeCall('Kết nối WebRTC thất bại.', true);
        }
      };

      return peer;
    },
    [closeCall],
  );

  // Bắt đầu gọi một thành viên trong dự án
  const startCall = useCallback(
    (targetUserId: string, targetName: string) => {
      if (
        !targetUserId ||
        sessionRef.current ||
        pendingInviteRef.current ||
        cancelPendingRef.current
      ) {
        return;
      }

      if (!socket.connected) {
        setError('Socket.IO chưa kết nối với máy chủ.');
        return;
      }

      pendingInviteRef.current = {
        userId: targetUserId,
        name: targetName,
      };

      setPeerName(targetName);
      setError(null);
      setStatus('calling');

      socket.emit('call:invite', {
        projectId,
        targetUserId,
      });
    },
    [projectId],
  );

  // Chấp nhận cuộc gọi đến
  const acceptCall = useCallback(async () => {
    const session = sessionRef.current;

    if (
      !session ||
      session.role !== 'callee' ||
      acceptingRef.current
    ) {
      return;
    }

    acceptingRef.current = true;
    setError(null);
    setStatus('connecting');

    try {
      // Chuẩn bị media trước khi báo người gọi tạo Offer
      await preparePeer(session.callId);

      if (sessionRef.current?.callId !== session.callId) {
        return;
      }

      socket.emit('call:accept', {
        callId: session.callId,
      });
    } catch (err) {
      if (sessionRef.current?.callId === session.callId) {
        closeCall(
          `Không thể bật camera/micro: ${errorMessage(err)}`,
          true,
        );
      }
    }
  }, [preparePeer, closeCall]);

  // Từ chối cuộc gọi đến
  const rejectCall = useCallback(() => {
    const session = sessionRef.current;

    if (session?.role !== 'callee') return;

    socket.emit('call:reject', {
      callId: session.callId,
    });

    closeCall();
  }, [closeCall]);

  // Chủ động kết thúc cuộc gọi
  const hangup = useCallback(() => {
    closeCall(null, true);
  }, [closeCall]);

  // Bật/tắt micro
  const toggleMicrophone = useCallback(() => {
    const tracks = localStreamRef.current?.getAudioTracks();

    if (!tracks?.length) return;

    const enabled = !tracks[0].enabled;

    tracks.forEach((track) => {
      track.enabled = enabled;
    });

    setMicrophoneEnabled(enabled);
  }, []);

  // Bật/tắt camera
  const toggleCamera = useCallback(() => {
    const tracks = localStreamRef.current?.getVideoTracks();

    if (!tracks?.length) return;

    const enabled = !tracks[0].enabled;

    tracks.forEach((track) => {
      track.enabled = enabled;
    });

    setCameraEnabled(enabled);
  }, []);

  useEffect(() => {
    // Áp dụng các ICE Candidate nhận trước SDP
    async function flushIce(peer: RTCPeerConnection) {
      const candidates = pendingIceRef.current.splice(0);

      for (const candidate of candidates) {
        if (peer.signalingState === 'closed') return;
        await peer.addIceCandidate(candidate);
      }
    }

    // Có cuộc gọi đến
    const onIncoming = (payload: IncomingCall) => {
      if (!payload?.callId) return;

      if (
        payload.projectId !== projectId ||
        sessionRef.current ||
        pendingInviteRef.current ||
        cancelPendingRef.current
      ) {
        socket.emit('call:reject', {
          callId: payload.callId,
        });
        return;
      }

      sessionRef.current = {
        callId: payload.callId,
        role: 'callee',
        peerUserId: payload.fromUserId,
        peerName: payload.fromName,
      };

      setPeerName(payload.fromName);
      setError(null);
      setStatus('incoming');
    };

    // Server xác nhận đã gửi lời mời
    const onOutgoing = (payload: OutgoingCall) => {
      const pending = pendingInviteRef.current;

      if (cancelPendingRef.current) {
        cancelPendingRef.current = false;

        socket.emit('call:hangup', {
          callId: payload.callId,
        });

        return;
      }

      if (
        !pending ||
        payload.projectId !== projectId ||
        payload.targetUserId !== pending.userId
      ) {
        socket.emit('call:hangup', {
          callId: payload.callId,
        });
        return;
      }

      sessionRef.current = {
        callId: payload.callId,
        role: 'caller',
        peerUserId: pending.userId,
        peerName: pending.name,
      };

      pendingInviteRef.current = null;
    };

    // Người nhận chấp nhận → người gọi tạo Offer
    const onAccepted = (payload: { callId: string }) => {
      const session = sessionRef.current;

      if (
        !session ||
        session.callId !== payload.callId ||
        session.role !== 'caller'
      ) {
        return;
      }

      setStatus('connecting');

      void (async () => {
        try {
          const peer = await preparePeer(session.callId);

          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);

          if (
            sessionRef.current?.callId === session.callId &&
            peer.localDescription
          ) {
            socket.emit('call:offer', {
              callId: session.callId,
              description: peer.localDescription.toJSON(),
            });
          }
        } catch (err) {
          if (sessionRef.current?.callId === session.callId) {
            closeCall(
              `Không thể tạo cuộc gọi: ${errorMessage(err)}`,
              true,
            );
          }
        }
      })();
    };

    // Người nhận xử lý Offer và trả Answer
    const onOffer = (payload: SignalPayload) => {
      const session = sessionRef.current;
      const peer = peerRef.current;

      if (
        !session ||
        session.role !== 'callee' ||
        session.callId !== payload.callId ||
        !peer ||
        payload.description?.type !== 'offer'
      ) {
        return;
      }

      void (async () => {
        try {
          await peer.setRemoteDescription(payload.description);
          await flushIce(peer);

          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);

          if (
            sessionRef.current?.callId === payload.callId &&
            peer.localDescription
          ) {
            socket.emit('call:answer', {
              callId: payload.callId,
              description: peer.localDescription.toJSON(),
            });
          }
        } catch (err) {
          if (sessionRef.current?.callId === payload.callId) {
            closeCall(
              `Không thể xử lý Offer: ${errorMessage(err)}`,
              true,
            );
          }
        }
      })();
    };

    // Người gọi nhận SDP Answer
    const onAnswer = (payload: SignalPayload) => {
      const session = sessionRef.current;
      const peer = peerRef.current;

      if (
        !session ||
        session.role !== 'caller' ||
        session.callId !== payload.callId ||
        !peer ||
        payload.description?.type !== 'answer'
      ) {
        return;
      }

      void (async () => {
        try {
          await peer.setRemoteDescription(payload.description);
          await flushIce(peer);
        } catch (err) {
          if (sessionRef.current?.callId === payload.callId) {
            closeCall(
              `Không thể xử lý Answer: ${errorMessage(err)}`,
              true,
            );
          }
        }
      })();
    };

    // Nhận ICE Candidate
    const onIce = (payload: IcePayload) => {
      if (
        sessionRef.current?.callId !== payload?.callId ||
        typeof payload.candidate?.candidate !== 'string'
      ) {
        return;
      }

      const peer = peerRef.current;

      if (!peer || !peer.remoteDescription) {
        pendingIceRef.current.push(payload.candidate);
        return;
      }

      void peer.addIceCandidate(payload.candidate).catch((err) => {
        console.error('WebRTC ICE error:', err);
      });
    };

    // Server kết thúc cuộc gọi
    const onEnded = (payload: {
      callId: string;
      reason: string;
    }) => {
      if (sessionRef.current?.callId !== payload.callId) return;

      closeCall(endReason(payload.reason));
    };

    // Lỗi từ server
    const onError = (payload: { message?: string }) => {
      if (!sessionRef.current && !pendingInviteRef.current) return;

      cancelPendingRef.current = false;
      closeCall(payload?.message ?? 'Không thể thực hiện cuộc gọi.', true);
    };

    // Socket mất kết nối
    const onDisconnect = () => {
      cancelPendingRef.current = false;

      if (sessionRef.current || pendingInviteRef.current) {
        closeCall('Mất kết nối với máy chủ.');
      }
    };

    // Thành viên bị thu hồi quyền
    const onAccessRevoked = (payload: { projectId: string }) => {
      if (
        payload.projectId === projectId &&
        (sessionRef.current || pendingInviteRef.current)
      ) {
        closeCall('Bạn không còn quyền truy cập dự án.', true);
      }
    };

    socket.on('call:incoming', onIncoming);
    socket.on('call:outgoing', onOutgoing);
    socket.on('call:accepted', onAccepted);
    socket.on('call:offer', onOffer);
    socket.on('call:answer', onAnswer);
    socket.on('call:ice', onIce);
    socket.on('call:ended', onEnded);
    socket.on('call:error', onError);
    socket.on('disconnect', onDisconnect);
    socket.on('project:access_revoked', onAccessRevoked);
    socket.on('project:deleted', onAccessRevoked);

    return () => {
      socket.off('call:incoming', onIncoming);
      socket.off('call:outgoing', onOutgoing);
      socket.off('call:accepted', onAccepted);
      socket.off('call:offer', onOffer);
      socket.off('call:answer', onAnswer);
      socket.off('call:ice', onIce);
      socket.off('call:ended', onEnded);
      socket.off('call:error', onError);
      socket.off('disconnect', onDisconnect);
      socket.off('project:access_revoked', onAccessRevoked);
      socket.off('project:deleted', onAccessRevoked);

      // Rời trang thì kết thúc cuộc gọi
      if (sessionRef.current || pendingInviteRef.current) {
        closeCall(null, true);
      }
    };
  }, [projectId, preparePeer, closeCall]);

  return {
    status,
    peerName,
    localStream,
    remoteStream,
    microphoneEnabled,
    cameraEnabled,
    error,
    startCall,
    acceptCall,
    rejectCall,
    hangup,
    toggleMicrophone,
    toggleCamera,
  };
}
