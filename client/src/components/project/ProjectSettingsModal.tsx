/*
 * Cài đặt dự án (CHỈ chủ dự án; BoardPage chỉ hiện nút này khi `project.role === 'OWNER'`, server vẫn kiểm tra và trả 403).
 *
 * Hai phần:
 *   1. Sửa tên / mô tả: PATCH /projects/:id, chỉ gửi trường đã đổi. Không có `version` nên người sửa sau thắng; để không
 *      ghi đè âm thầm, nếu người khác vừa sửa dự án trong lúc hộp đang mở (`project.updatedAt` khác lúc mở) thì báo và
 *      cho chọn "Dùng bản mới".
 *   2. Xóa dự án: phải gõ ĐÚNG tên dự án. So với `project.name` HIỆN TẠI (prop luôn là bản mới nhất, kể cả khi người khác
 *      vừa đổi tên), và gửi chính `project.name` làm `confirmName`, nên không bao giờ gửi một tên đã cũ.
 *
 * Đang gửi thì không đóng được (Esc / bấm nền / Hủy) để không tưởng đã hủy mà thao tác vẫn chạy.
 */
import { useId, useState, type FormEvent } from 'react';
import { ApiError, getErrorMessage, getFieldErrors } from '../../api/client';
import { removeProject, updateProject, type UpdatedProject } from '../../api/projects';
import type { Project } from '../../types';
import { compactErrors, LIMITS, validateProjectDescription, validateProjectName } from '../../utils/validation';
import { Button } from '../common/Button';
import { ErrorMessage } from '../common/ErrorMessage';
import { Modal } from '../common/Modal';
import { TextAreaField } from '../common/TextAreaField';
import { TextField } from '../common/TextField';
import styles from './ProjectSettingsModal.module.css';

interface ProjectSettingsModalProps {
  /** Bản mới nhất của dự án (BoardPage cập nhật theo sự kiện project:updated) */
  project: Project;
  /** Đã lưu: trang gộp bản mới vào project (giữ role / memberCount) */
  onSaved: (project: UpdatedProject) => void;
  /** Đã xóa dự án: trang đưa về Dự án của tôi */
  onDeleted: () => void;
  onClose: () => void;
}

type Field = 'name' | 'description';
type Errors = Partial<Record<Field, string>>;

export function ProjectSettingsModal({ project, onSaved, onDeleted, onClose }: ProjectSettingsModalProps) {
  const uid = useId();
  const formId = `${uid}-form`;
  const deleteTitleId = `${uid}-delete-title`;
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  // BẢN GỐC: dự án ở thời điểm mở hộp (cập nhật lại khi bấm "Dùng bản mới" hoặc lưu xong). Hai việc dựa vào nó:
  //   - `changedElsewhere`: `project.updatedAt` khác bản gốc nghĩa là có người khác vừa sửa;
  //   - `patch`/`hasChanges`: chỉ tính trường MÌNH đã sửa so với bản gốc. Nếu so với `project` mới nhất thì khi người khác
  //     đổi tên A→B lúc mình chưa gõ gì, ô tên (còn là A) trông như "đã sửa" và nút Lưu sáng, bấm vào sẽ ghi đè về A.
  const [base, setBase] = useState({ name: project.name, description: project.description, updatedAt: project.updatedAt });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmText, setConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const busy = saving || deleting;
  const changedElsewhere = project.updatedAt !== base.updatedAt;

  // Trường nào mình đã sửa (khác bản gốc) thì mới gửi
  const patch: { name?: string; description?: string } = {};
  if (name.trim() !== base.name) patch.name = name.trim();
  if (description.trim() !== base.description) patch.description = description.trim();
  const hasChanges = Object.keys(patch).length > 0;

  const handleClose = () => {
    if (!busy) onClose();
  };

  function adoptLatest() {
    setName(project.name);
    setDescription(project.description);
    setBase({ name: project.name, description: project.description, updatedAt: project.updatedAt });
    setErrors({});
    setFormError(null);
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !hasChanges) return;

    const clientErrors = compactErrors({
      name: patch.name !== undefined ? validateProjectName(patch.name) : undefined,
      description: patch.description !== undefined ? validateProjectDescription(patch.description) : undefined,
    });
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const saved = await updateProject(project.id, patch);
      setBase({ name: saved.name, description: saved.description, updatedAt: saved.updatedAt });
      onSaved(saved);
      onClose();
    } catch (err) {
      const fieldErrors = getFieldErrors(err);
      setErrors(fieldErrors);
      if (Object.keys(fieldErrors).length === 0) {
        // 403: vừa bị hạ quyền; BoardPage cũng sẽ đóng hộp khi nhận member:role_changed
        setFormError(getErrorMessage(err));
      }
      setSaving(false);
    }
  }

  const canDelete = confirmText.trim() === project.name;

  async function handleDelete(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !canDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await removeProject(project.id, project.name);
      onDeleted();
    } catch (err) {
      // 404: dự án đã bị xóa (người khác, hoặc tab khác của mình) → mục đích đã đạt
      if (err instanceof ApiError && err.status === 404) {
        onDeleted();
        return;
      }
      // 400: tên vừa bị đổi giữa lúc gõ; ô xác nhận giờ so với tên mới nên người dùng gõ lại
      setDeleteError(getErrorMessage(err));
      setDeleting(false);
    }
  }

  return (
    <Modal
      title="Cài đặt dự án"
      onClose={handleClose}
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={busy}>
            Hủy
          </Button>
          {/* Nút nằm ngoài <form> (ở chân hộp thoại) nên nối vào form bằng thuộc tính form */}
          <Button type="submit" form={formId} loading={saving} disabled={!hasChanges || deleting}>
            Lưu thay đổi
          </Button>
        </>
      }
    >
      <div className={styles.content}>
        {changedElsewhere && (
          <div className={styles.notice} role="status">
            <span>Dự án vừa được người khác cập nhật. Nếu bạn lưu, thay đổi của bạn sẽ ghi đè bản đó.</span>
            <Button variant="secondary" onClick={adoptLatest} disabled={busy}>
              Dùng bản mới
            </Button>
          </div>
        )}

        <form id={formId} className={styles.form} onSubmit={handleSave} noValidate>
          {formError && <ErrorMessage>{formError}</ErrorMessage>}
          <TextField
            label="Tên dự án"
            name="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErrors((prev) => ({ ...prev, name: undefined }));
            }}
            error={errors.name}
            maxLength={LIMITS.projectNameMax}
            disabled={deleting}
            required
          />
          <TextAreaField
            label="Mô tả (không bắt buộc)"
            name="description"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              setErrors((prev) => ({ ...prev, description: undefined }));
            }}
            error={errors.description}
            hint={`${description.trim().length}/${LIMITS.projectDescriptionMax} ký tự`}
            maxLength={LIMITS.projectDescriptionMax}
            disabled={deleting}
          />
        </form>

        <section className={styles.danger} aria-labelledby={deleteTitleId}>
          <h3 id={deleteTitleId} className={styles.dangerTitle}>
            Xóa dự án
          </h3>
          <p className={styles.dangerText}>
            Xóa vĩnh viễn dự án <strong>{project.name}</strong> cùng mọi cột, thẻ, bình luận và tin nhắn của nó. Không thể hoàn tác.
          </p>
          <form className={styles.form} onSubmit={handleDelete} noValidate>
            <TextField
              label="Gõ chính xác tên dự án để xác nhận"
              name="confirmName"
              value={confirmText}
              onChange={(e) => {
                setConfirmText(e.target.value);
                setDeleteError(null);
              }}
              hint={`Tên cần gõ: ${project.name}`}
              autoComplete="off"
              disabled={saving}
            />
            {deleteError && <ErrorMessage>{deleteError}</ErrorMessage>}
            <div>
              <Button type="submit" variant="danger" disabled={!canDelete || saving} loading={deleting}>
                Xóa dự án này
              </Button>
            </div>
          </form>
        </section>
      </div>
    </Modal>
  );
}
