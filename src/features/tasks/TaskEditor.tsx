import { useState } from 'react';
import Dialog from '../../components/Dialog';

export default function TaskEditor({ initialTitle, initialDescription, creating, busy, error, onSave, onClose }: {
  initialTitle: string; initialDescription: string; creating: boolean; busy: boolean; error: string | null;
  onSave: (title: string,description: string) => Promise<void>; onClose: () => void;
}) {
  const [title,setTitle]=useState(initialTitle);
  const [description,setDescription]=useState(initialDescription);
  const [validation,setValidation]=useState<string | null>(null);
  return <Dialog inline={!creating} title={creating?'新建任务':'编辑任务'} busy={busy} onClose={onClose}>
    <form onSubmit={event => {event.preventDefault();if (busy) return;if (!title.trim()) {setValidation('名称不能为空');return;}setValidation(null);void onSave(title.trim(),description);}}>
      <label>任务名称<input autoFocus value={title} disabled={busy} onChange={event => {setTitle(event.target.value);setValidation(null);}} /></label>
      <label>备注<textarea rows={creating?5:3} value={description} disabled={busy} onChange={event => setDescription(event.target.value)} /></label>
      {(validation || error) && <p role="alert" className="form-error">{validation || error}</p>}
      {error && !creating && initialDescription && <details><summary>查看原备注</summary><p className="task-note">{initialDescription}</p></details>}
      <div className="dialog-actions"><button type="button" disabled={busy} onClick={onClose}>取消</button><button type="submit" className="primary" disabled={busy}>{busy?'保存中…':creating?'创建任务':'保存修改'}</button></div>
    </form>
  </Dialog>;
}
