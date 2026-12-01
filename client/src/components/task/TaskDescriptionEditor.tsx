
import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';

import { useAuth } from '../../hooks/useAuth';
import styles from './TaskDescriptionEditor.module.css';

interface TaskDescriptionEditorProps {
  taskId: string;
  descriptionText: string;
}

interface CursorPosition {
  anchor: number;
  head: number;
}

interface Collaborator {
  clientId: number;
  userId: string;
  name: string;
  cursor: CursorPosition | null;
}

function getLineColumn(text: string, offset: number) {
  const before = text.slice(0, Math.min(Math.max(offset, 0), text.length));
  const lines = before.split('\n');

  return {
    line: lines.length,
    column: lines[lines.length - 1].length + 1,
  };
}

function isCursor(value: unknown): value is CursorPosition {
  if (!value || typeof value !== 'object') return false;

  const cursor = value as Record<string, unknown>;

  return (
    typeof cursor.anchor === 'number' &&
    Number.isFinite(cursor.anchor) &&
    typeof cursor.head === 'number' &&
    Number.isFinite(cursor.head)
  );
}

export function TaskDescriptionEditor({
  taskId,
  descriptionText,
}: TaskDescriptionEditorProps) {
  const { user } = useAuth();

  const [value, setValue] = useState('');
  const [connected, setConnected] = useState(false);
  const [synced, setSynced] = useState(false);
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);

  const docRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<WebsocketProvider | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    // Tạo tài liệu riêng cho từng công việc
    const doc = new Y.Doc();

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';

    const yjsUrl =
      import.meta.env.VITE_YJS_URL ||
      `${protocol}//${window.location.host}/yjs`;

    const provider = new WebsocketProvider(
      yjsUrl,
      `task:${taskId}`,
      doc,
    );

    const text = doc.getText('description');

    docRef.current = doc;
    providerRef.current = provider;

    // Đồng bộ văn bản từ tài liệu Yjs
    const updateText = () => {
      setValue(text.toString());
    };

    // Cập nhật danh sách và vị trí con trỏ của người khác
    const updateCollaborators = () => {
      const others: Collaborator[] = [];

      provider.awareness.getStates().forEach((state, clientId) => {
        if (clientId === doc.clientID) return;

        const person = state.user as
          | { id?: string; name?: string }
          | undefined;

        if (!person?.id) return;

        others.push({
          clientId,
          userId: person.id,
          name: person.name ?? 'Thành viên',
          cursor: isCursor(state.cursor) ? state.cursor : null,
        });
      });

      others.sort((a, b) => a.name.localeCompare(b.name));
      setCollaborators(others);
    };

    const onStatus = (event: { status: string }) => {
      const isConnected = event.status === 'connected';

      setConnected(isConnected);

      if (!isConnected) {
        setSynced(false);
        setCollaborators([]);
      }
    };

    const onSync = (isSynced: boolean) => {
      setSynced(isSynced);

      if (isSynced) {
        updateText();
        updateCollaborators();
      }
    };

    // Giới thiệu tài khoản với các thành viên cùng tài liệu
    provider.awareness.setLocalStateField('user', {
      id: user?.id,
      name: user?.name ?? 'Thành viên',
    });

    // Chưa có con trỏ cho đến khi textarea được focus
    provider.awareness.setLocalStateField('cursor', null);

    text.observe(updateText);
    provider.awareness.on('change', updateCollaborators);
    provider.on('status', onStatus);
    provider.on('sync', onSync);

    setConnected(provider.wsconnected);
    setSynced(provider.synced);

    updateText();
    updateCollaborators();

    return () => {
      // Dọn tài liệu và các listener khi đóng thẻ
      text.unobserve(updateText);
      provider.awareness.off('change', updateCollaborators);
      provider.off('status', onStatus);
      provider.off('sync', onSync);

      provider.awareness.setLocalStateField('cursor', null);

      provider.destroy();
      doc.destroy();

      if (docRef.current === doc) docRef.current = null;
      if (providerRef.current === provider) providerRef.current = null;
    };
  }, [taskId, user?.id, user?.name]);

  // Gửi vị trí con trỏ và vùng chọn cho người khác
  function updateCursor() {
    const textarea = textareaRef.current;
    const provider = providerRef.current;

    if (!textarea || !provider || !connected || !synced) return;

    const cursor: CursorPosition = {
      anchor: textarea.selectionStart,
      head: textarea.selectionEnd,
    };

    const previous = provider.awareness.getLocalState()?.cursor;

    if (
      isCursor(previous) &&
      previous.anchor === cursor.anchor &&
      previous.head === cursor.head
    ) {
      return;
    }

    provider.awareness.setLocalStateField('cursor', cursor);
  }

  // Ẩn con trỏ khi không còn focus vào textarea
  function clearCursor() {
    providerRef.current?.awareness.setLocalStateField('cursor', null);
  }

  // Ghi thay đổi vào Yjs
  function handleChange(newValue: string) {
    const doc = docRef.current;

    if (!doc || !synced || !connected) return;

    const text = doc.getText('description');
    const oldValue = text.toString();

    let start = 0;

    while (
      start < oldValue.length &&
      start < newValue.length &&
      oldValue[start] === newValue[start]
    ) {
      start++;
    }

    let oldEnd = oldValue.length;
    let newEnd = newValue.length;

    while (
      oldEnd > start &&
      newEnd > start &&
      oldValue[oldEnd - 1] === newValue[newEnd - 1]
    ) {
      oldEnd--;
      newEnd--;
    }

    doc.transact(() => {
      if (oldEnd > start) {
        text.delete(start, oldEnd - start);
      }

      if (newEnd > start) {
        text.insert(start, newValue.slice(start, newEnd));
      }
    });

    // DOM cập nhật vùng chọn sau thao tác nhập
    queueMicrotask(updateCursor);
  }

  return (
    <div className={styles.editor} data-task-id={taskId}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <strong>Mô tả công việc</strong>

        <span
          style={{
            fontSize: 12,
            color: connected && synced ? '#16a34a' : '#64748b',
          }}
        >
          {connected
            ? synced
              ? '● Đã đồng bộ'
              : '● Đang đồng bộ'
            : '○ Mất kết nối'}
        </span>
      </div>

      {collaborators.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 13,
            color: 'var(--color-text-muted)',
          }}
        >
          <strong>Đang cùng chỉnh sửa:</strong>

          {collaborators.map((person) => {
            const position = person.cursor
              ? getLineColumn(value, person.cursor.head)
              : null;

            const selection = person.cursor
              ? Math.abs(person.cursor.head - person.cursor.anchor)
              : 0;

            return (
              <div key={person.clientId}>
                <span>● {person.name}</span>

                {position ? (
                  <span>
                    {' '}— dòng {position.line}, cột {position.column}
                    {selection > 0 ? ` · đang chọn ${selection} ký tự` : ''}
                  </span>
                ) : (
                  <span> — đang xem tài liệu</span>
                )}
              </div>
            );
          })}
        </div>
      )}

      <textarea
        ref={textareaRef}
        value={value}
        onChange={(event) => handleChange(event.target.value)}
        onSelect={updateCursor}
        onKeyUp={updateCursor}
        onClick={updateCursor}
        onFocus={updateCursor}
        onBlur={clearCursor}
        disabled={!synced || !connected}
        placeholder={
          synced
            ? 'Nhập mô tả công việc...'
            : 'Đang tải tài liệu cộng tác...'
        }
        rows={8}
        style={{
          width: '100%',
          minHeight: 180,
          padding: 12,
          borderRadius: 8,
          border: '1px solid #cbd5e1',
          background: 'var(--color-surface)',
          color: 'inherit',
          resize: 'vertical',
          fontFamily: 'inherit',
          fontSize: 14,
          lineHeight: 1.6,
        }}
      />

      <p className={styles.note}>
        Nội dung được đồng bộ qua Yjs, không cần nhấn Lưu.
      </p>

      {!synced && descriptionText.trim() && (
        <p className={styles.note}>
          Đang kết nối để tải nội dung đã lưu.
        </p>
      )}
    </div>
  );
}
