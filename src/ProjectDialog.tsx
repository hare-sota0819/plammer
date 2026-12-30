import { LayoutTemplate } from 'lucide-react';
import { useState } from 'react';
import type { Project, TemplateSummary } from './types';
import { ChoiceRow } from './PhoneField';
import { ProjectColourPicker } from './ProjectColour';
import { PicturePicker, projectPicture } from './pictures';
import { useDraft } from './draft';
import { usePhone } from './phone';
import { isMac } from './platform';
import { DraftNote, Modal } from './ui';

export default function ProjectDialog({
  project,
  remove = false,
  fresh,
  taskCount,
  sessionCount,
  close,
  notify,
  busy,
  templates,
  openTemplate,
  onReceive,
  onSave,
  onArchive,
  onDelete,
}: {
  project?: Project;
  /** Opened only to say yes to deleting it. */
  remove?: boolean;
  /** The colour a new project starts in: the first of the twelve that no open project has. */
  fresh: string;
  taskCount: number;
  sessionCount: number;
  close: () => void;
  notify: (message: string) => void;
  busy: boolean;
  templates: TemplateSummary[];
  openTemplate: (mode: 'save' | 'load') => void;
  /** Goes on to a link someone sent, in place of a new project made by hand. */
  onReceive: () => void;
  onSave: (fields: {
    name: string;
    color: string;
    mark: string;
    template: string;
  }) => Promise<boolean>;
  onArchive: () => Promise<unknown>;
  onDelete: () => Promise<unknown>;
}) {
  const phone = usePhone();
  const draft = useDraft(project ? `project:${project.id}` : 'project:new', {
    name: project?.name || '',
    color: project?.color || fresh,
    // Its picture: chosen, none, or (as it starts) whichever its name calls for.
    mark: project?.mark || '',
    // A saved make-up to start a new project from; '' for an empty one.
    template: '',
  });
  const { name, color, mark } = draft.value,
    template = templates.some((item) => item.id === draft.value.template)
      ? draft.value.template
      : '',
    setName = (value: string) => draft.set({ name: value }),
    setColor = (value: string) => draft.set({ color: value }),
    setMark = (value: string) => draft.set({ mark: value });
  const [confirmDelete, setConfirmDelete] = useState(remove);
  const leave = () => {
    if (draft.dirty) notify('쓰던 내용은 보관해 뒀어요. 다시 열면 이어서 쓸 수 있어요.');
    close();
  };
  return (
    <Modal
      title={confirmDelete ? '프로젝트 삭제' : project ? '프로젝트 수정' : '새 프로젝트'}
      onClose={leave}
      size={confirmDelete ? 'confirm' : undefined}
    >
      {confirmDelete ? (
        <div className="delete-confirmation">
          <h3>{project?.name}</h3>
          <p>
            업무 {taskCount}개와 집중 기록 {sessionCount}개도 함께 삭제돼요. 30일 안에는 아카이브의
            ‘최근 삭제한 항목’에서 되살릴 수 있어요.
          </p>
          {isMac && (
            <p>
              Apple 미리알림과 캘린더의 원본은 유지돼요. 연결된 미리알림은 다시 가져오지 않아요.
            </p>
          )}
          <div className="modal-actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => (remove ? close() : setConfirmDelete(false))}
            >
              취소
            </button>
            <button className="danger-button" disabled={busy} onClick={() => void onDelete()}>
              삭제
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSave({ name, color, mark, template }).then((saved) => saved && draft.clear());
          }}
        >
          {draft.restored && <DraftNote reset={draft.reset} />}
          <label className="field">
            <span>프로젝트 이름</span>
            <input
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 새 프로젝트"
              autoFocus
            />
          </label>
          <div className="field">
            <span>프로젝트 색상</span>
            <ProjectColourPicker
              value={color}
              name={name}
              picture={projectPicture({ name, mark })}
              onChange={setColor}
            />
          </div>
          <div className="field">
            <span>그림</span>
            <PicturePicker mark={mark} name={name} color={color} onChange={setMark} />
          </div>
          {!project && templates.length > 0 && (
            <div className={phone ? 'field-rows' : undefined}>
              <ChoiceRow
                label="저장한 구성에서 시작"
                hint="선택"
                title="저장한 구성"
                name="저장한 구성"
                icon={<LayoutTemplate size={20} />}
                value={template}
                onChange={(value) => draft.set({ template: value })}
                options={[
                  { value: '', label: '빈 프로젝트' },
                  ...templates.map((item) => ({
                    value: item.id,
                    label: item.name,
                    note: `업무 ${item.taskCount}개`,
                  })),
                ]}
              />
            </div>
          )}
          {!project && (
            <div className="setting-row">
              <span>
                받은 구성
                <small>누가 보내 준 구성 링크로 프로젝트를 만들어요.</small>
              </span>
              <div className="setting-controls">
                <button type="button" className="text-button" onClick={onReceive}>
                  링크로 받기
                </button>
              </div>
            </div>
          )}
          {project && !project.archived && (
            <div className="setting-row">
              <span>
                구성
                <small>업무와 단계, 순서를 이름 붙여 저장해 두고 비슷한 프로젝트에 불러와요.</small>
              </span>
              <div className="setting-controls">
                <button
                  type="button"
                  className="text-button"
                  disabled={!taskCount}
                  onClick={() => openTemplate('save')}
                >
                  구성 저장
                </button>
                <button type="button" className="text-button" onClick={() => openTemplate('load')}>
                  구성 불러오기
                </button>
              </div>
            </div>
          )}
          {project && (
            <div className="setting-row">
              <span>
                보관
                <small>보관하면 업무와 집중 기록을 유지한 채 목록에서 숨겨요.</small>
              </span>
              <div className="setting-controls">
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => void onArchive()}
                >
                  {project.archived ? '프로젝트 복원' : '프로젝트 보관'}
                </button>
              </div>
            </div>
          )}
          <div className="modal-actions">
            {project && (
              <button
                type="button"
                className="danger-link"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                프로젝트 삭제
              </button>
            )}
            <button type="button" className="secondary" onClick={leave}>
              취소
            </button>
            <button className="primary" disabled={busy || !name.trim()}>
              저장
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
