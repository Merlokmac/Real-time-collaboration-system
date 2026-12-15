
import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { getErrorMessage } from '../../api/client';
import { listMembers } from '../../api/members';
import { useAuth } from '../../hooks/useAuth';
import { useVideoCall } from '../../hooks/useVideoCall';
import type { ProjectMember } from '../../types';

interface VideoCallPanelProps {
  projectId: string;
}

type IconName =
  | 'video'
  | 'video-off'
  | 'mic'
  | 'mic-off'
  | 'phone'
  | 'hangup'
  | 'close';

function CallIcon({
  name,
  size = 22,
}: {
  name: IconName;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === 'video' && (
        <>
          <rect x="2" y="5" width="15" height="14" rx="3" />
          <path d="m17 10 5-3v10l-5-3" />
        </>
      )}

      {name === 'video-off' && (
        <>
          <path d="M3 3 21 21" />
          <path d="M10 5H6a4 4 0 0 0-4 4v6a4 4 0 0 0 4 4h10" />
          <path d="m17 10 5-3v10l-3-2" />
        </>
      )}

      {name === 'mic' && (
        <>
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0" />
          <path d="M12 17v5M8 22h8" />
        </>
      )}

      {name === 'mic-off' && (
        <>
          <path d="M2 2 22 22" />
          <path d="M9 9v2a3 3 0 0 0 5 2" />
          <path d="M15 9V5a3 3 0 0 0-5-2.8" />
          <path d="M5 10a7 7 0 0 0 12 4" />
          <path d="M19 10a7 7 0 0 1-1 4" />
          <path d="M12 17v5M8 22h8" />
        </>
      )}

      {name === 'phone' && (
        <path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 3a2 2 0 0 1-.6 1.8L7.4 10a16 16 0 0 0 6.6 6.6l1.5-1.6a2 2 0 0 1 1.8-.6l3 .5a2 2 0 0 1 1.7 2Z" />
      )}

      {name === 'hangup' && (
        <path d="M2 15.5v-3c0-1 .7-1.9 1.7-2.2a28 28 0 0 1 16.6 0c1 .3 1.7 1.2 1.7 2.2v3c0 1.1-.9 2-2 2h-3a2 2 0 0 1-2-2v-1.7a22 22 0 0 0-6 0v1.7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z" />
      )}

      {name === 'close' && (
        <path d="M18 6 6 18M6 6l12 12" />
      )}
    </svg>
  );
}

type ButtonTone = 'blue' | 'green' | 'red' | 'light';

const buttonColors: Record<
  ButtonTone,
  { background: string; color: string }
> = {
  blue: { background: '#087aff', color: '#ffffff' },
  green: { background: '#16a34a', color: '#ffffff' },
  red: { background: '#ef4444', color: '#ffffff' },
  light: { background: '#edf2f7', color: '#334155' },
};

function RoundButton({
  icon,
  label,
  tone = 'light',
  onClick,
}: {
  icon: IconName;
  label: string;
  tone?: ButtonTone;
  onClick: () => void;
}) {
  const colors = buttonColors[tone];

  return (
    <div
      style={{
        display: 'grid',
        justifyItems: 'center',
        gap: 7,
      }}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        title={label}
        style={{
          display: 'grid',
          placeItems: 'center',
          width: 52,
          height: 52,
          border: 'none',
          borderRadius: '50%',
          background: colors.background,
          color: colors.color,
          cursor: 'pointer',
          transition: 'transform 0.15s ease',
        }}
      >
        <CallIcon name={icon} size={23} />
      </button>

      <span
        style={{
          fontSize: 12,
          color: '#64748b',
          textAlign: 'center',
        }}
      >
        {label}
      </span>
    </div>
  );
}

const panelStyle: CSSProperties = {
  position: 'fixed',
  right: 20,
  bottom: 20,
  zIndex: 1200,
  width: 400,
  maxWidth: 'calc(100vw - 40px)',
  padding: 18,
  background: '#ffffff',
  color: '#0f172a',
  border: '1px solid #e2e8f0',
  borderRadius: 20,
  boxShadow: '0 14px 45px rgba(0, 0, 0, 0.2)',
};

const videoStyle: CSSProperties = {
  display: 'block',
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  background: '#0f172a',
};

export function VideoCallPanel({ projectId }: VideoCallPanelProps) {
  const { user } = useAuth();

  const {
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
  } = useVideoCall(projectId);

  const [expanded, setExpanded] = useState(false);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [membersError, setMembersError] = useState<string | null>(null);
  const [loadingMembers, setLoadingMembers] = useState(true);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  // Tải danh sách thành viên trong dự án
  useEffect(() => {
    const controller = new AbortController();

    async function loadMembers() {
      setLoadingMembers(true);

      try {
        const result = await listMembers(projectId, {
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        setMembers(result);
        setMembersError(null);
      } catch (err) {
        if (controller.signal.aborted) return;

        setMembersError(getErrorMessage(err));
      } finally {
        if (!controller.signal.aborted) {
          setLoadingMembers(false);
        }
      }
    }

    void loadMembers();

    return () => controller.abort();
  }, [projectId]);

  // Hiển thị camera của mình
  useEffect(() => {
    const video = localVideoRef.current;
    if (!video) return;

    video.srcObject = localStream;

    return () => {
      video.srcObject = null;
    };
  }, [localStream, status]);

  // Hiển thị video của người còn lại
  useEffect(() => {
    const video = remoteVideoRef.current;
    if (!video) return;

    video.srcObject = remoteStream;

    return () => {
      video.srcObject = null;
    };
  }, [remoteStream, status]);

  const availableMembers = members.filter(
    (member) => member.userId !== user?.id,
  );

  const selectedMember =
    availableMembers.find(
      (member) => member.userId === selectedUserId,
    ) ?? availableMembers[0];

  const visible = expanded || status !== 'idle';
  const inCall = status === 'connecting' || status === 'connected';

  function handleStartCall() {
    if (!selectedMember) return;

    setExpanded(true);

    startCall(
      selectedMember.userId,
      selectedMember.user.name,
    );
  }

  // Nút nổi khi chưa mở bảng gọi video
  if (!visible) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        aria-label="Mở gọi video"
        style={{
          position: 'fixed',
          right: 20,
          bottom: 20,
          zIndex: 1200,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '13px 18px',
          background: '#087aff',
          color: '#ffffff',
          border: 'none',
          borderRadius: 999,
          boxShadow: '0 6px 24px rgba(8,122,255,0.3)',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        <CallIcon name="video" size={21} />
        <span>Gọi video</span>
      </button>
    );
  }

  return (
    <section style={panelStyle} aria-label="Cuộc gọi video">
      {/* Thanh tiêu đề */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 16,
        }}
      >
        <div>
          <strong
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              fontSize: 17,
            }}
          >
            <span style={{ color: '#087aff' }}>
              <CallIcon name="video" size={22} />
            </span>
            Video Call
          </strong>

          <p
            style={{
              margin: '5px 0 0',
              fontSize: 12,
              color: '#64748b',
            }}
          >
            Gọi video trực tiếp 1–1
          </p>
        </div>

        {status === 'idle' && (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label="Đóng bảng gọi video"
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 34,
              height: 34,
              border: 'none',
              borderRadius: '50%',
              background: '#f1f5f9',
              color: '#475569',
              cursor: 'pointer',
            }}
          >
            <CallIcon name="close" size={18} />
          </button>
        )}
      </div>

      {/* Thông báo lỗi */}
      {error && (
        <div
          role="alert"
          style={{
            padding: 11,
            marginBottom: 14,
            background: '#fef2f2',
            color: '#b91c1c',
            borderRadius: 10,
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      {/* Chọn thành viên */}
      {status === 'idle' && (
        <div style={{ display: 'grid', gap: 13 }}>
          <label
            htmlFor="video-call-member"
            style={{ fontSize: 13, fontWeight: 600 }}
          >
            Chọn người muốn gọi
          </label>

          <select
            id="video-call-member"
            value={selectedMember?.userId ?? ''}
            onChange={(event) =>
              setSelectedUserId(event.target.value)
            }
            disabled={loadingMembers || !availableMembers.length}
            style={{
              width: '100%',
              padding: 11,
              border: '1px solid #cbd5e1',
              borderRadius: 10,
              background: '#ffffff',
              color: '#0f172a',
            }}
          >
            {!availableMembers.length && (
              <option value="">
                {loadingMembers
                  ? 'Đang tải thành viên...'
                  : 'Chưa có thành viên khác'}
              </option>
            )}

            {availableMembers.map((member) => (
              <option
                key={member.userId}
                value={member.userId}
              >
                {member.user.name}
              </option>
            ))}
          </select>

          {membersError && (
            <p style={{ fontSize: 13, color: '#b91c1c' }}>
              {membersError}
            </p>
          )}

          <button
            type="button"
            onClick={handleStartCall}
            disabled={!selectedMember}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              width: '100%',
              padding: 12,
              border: 'none',
              borderRadius: 999,
              background: selectedMember ? '#087aff' : '#cbd5e1',
              color: '#ffffff',
              fontWeight: 600,
              cursor: selectedMember ? 'pointer' : 'not-allowed',
            }}
          >
            <CallIcon name="video" size={20} />
            Bắt đầu cuộc gọi
          </button>

          <p
            style={{
              margin: 0,
              color: '#64748b',
              fontSize: 12,
            }}
          >
            Người nhận phải đang online trong cùng dự án.
          </p>
        </div>
      )}

      {/* Đang gọi */}
      {status === 'calling' && (
        <div
          style={{
            display: 'grid',
            justifyItems: 'center',
            gap: 16,
            padding: '22px 0',
          }}
        >
          <div
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 78,
              height: 78,
              borderRadius: '50%',
              background: '#e8f2ff',
              color: '#087aff',
            }}
          >
            <CallIcon name="video" size={35} />
          </div>

          <div style={{ textAlign: 'center' }}>
            <strong>{peerName}</strong>
            <p style={{ color: '#64748b', fontSize: 13 }}>
              Đang chờ trả lời...
            </p>
          </div>

          <RoundButton
            icon="hangup"
            label="Hủy cuộc gọi"
            tone="red"
            onClick={hangup}
          />
        </div>
      )}

      {/* Có cuộc gọi đến */}
      {status === 'incoming' && (
        <div
          style={{
            display: 'grid',
            justifyItems: 'center',
            gap: 18,
            padding: '22px 0',
          }}
        >
          <div
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 78,
              height: 78,
              borderRadius: '50%',
              background: '#e8f2ff',
              color: '#087aff',
            }}
          >
            <CallIcon name="video" size={35} />
          </div>

          <div style={{ textAlign: 'center' }}>
            <strong style={{ fontSize: 17 }}>
              {peerName}
            </strong>
            <p style={{ color: '#64748b', fontSize: 13 }}>
              Cuộc gọi video đến...
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: 42,
            }}
          >
            <RoundButton
              icon="hangup"
              label="Từ chối"
              tone="red"
              onClick={rejectCall}
            />

            <RoundButton
              icon="phone"
              label="Chấp nhận"
              tone="green"
              onClick={() => void acceptCall()}
            />
          </div>
        </div>
      )}

      {/* Màn hình cuộc gọi */}
      {inCall && (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ fontSize: 13, color: '#64748b' }}>
            {status === 'connected'
              ? `Đã kết nối với ${peerName}`
              : `Đang kết nối với ${peerName}...`}
          </div>

          <div
            style={{
              position: 'relative',
              height: 245,
              overflow: 'hidden',
              borderRadius: 15,
              background: '#0f172a',
            }}
          >
            {/* Video người bên kia */}
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              style={videoStyle}
              aria-label="Video người đang gọi"
            />

            {!remoteStream && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'grid',
                  placeItems: 'center',
                  color: '#cbd5e1',
                  fontSize: 13,
                  pointerEvents: 'none',
                }}
              >
                Đang chờ video từ {peerName}
              </div>
            )}

            {/* Camera của mình */}
            <div
              style={{
                position: 'absolute',
                right: 10,
                bottom: 10,
                width: 112,
                height: 85,
                overflow: 'hidden',
                border: '2px solid white',
                borderRadius: 11,
                background: '#1e293b',
              }}
            >
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                style={{
                  ...videoStyle,
                  transform: 'scaleX(-1)',
                }}
                aria-label="Camera của tôi"
              />

              {!cameraEnabled && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'grid',
                    placeItems: 'center',
                    background: '#1e293b',
                    color: '#ffffff',
                    fontSize: 12,
                  }}
                >
                  Camera đã tắt
                </div>
              )}
            </div>
          </div>

          {/* Các nút giống Messenger */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: 26,
              padding: '6px 0',
            }}
          >
            <RoundButton
              icon={microphoneEnabled ? 'mic' : 'mic-off'}
              label={microphoneEnabled ? 'Tắt micro' : 'Bật micro'}
              tone={microphoneEnabled ? 'light' : 'blue'}
              onClick={toggleMicrophone}
            />

            <RoundButton
              icon={cameraEnabled ? 'video' : 'video-off'}
              label={cameraEnabled ? 'Tắt camera' : 'Bật camera'}
              tone={cameraEnabled ? 'light' : 'blue'}
              onClick={toggleCamera}
            />

            <RoundButton
              icon="hangup"
              label="Kết thúc"
              tone="red"
              onClick={hangup}
            />
          </div>
        </div>
      )}
    </section>
  );
}
