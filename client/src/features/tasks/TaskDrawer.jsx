import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DOC_MAX_MB, TASK_REPEATS } from '@capms/shared';
import { Paperclip, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { Select, Textarea } from '@/components/ui/form-controls';
import { QueryState } from '@/components/ui/query-state';
import { errorMessage } from '@/lib/api';
import { openLink } from '@/lib/openLink';
import { cn, formatDateTime, formatDay, formatSize } from '@/lib/utils';
import { tasksApi, useRefreshTasks } from './api';
import { DueDate, PriorityBadge } from './parts';
import { TaskFormDialog } from './TaskFormDialog';

const Row = ({ label, children }) => (
  <div className="flex gap-3">
    <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
    <dd className="min-w-0 break-words">{children || '-'}</dd>
  </div>
);

function Files({ task, run }) {
  const input = useRef(null);
  const onPick = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > DOC_MAX_MB * 1024 * 1024) toast.error(`The file is too big. The limit is ${DOC_MAX_MB} MB`);
    else run(() => tasksApi.addFile(task.id, file));
  };
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Files</h3>
        <input ref={input} type="file" hidden aria-label="Task file" accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg,.webp" onChange={onPick} />
        <Button variant="outline" size="sm" onClick={() => input.current.click()}>
          <Paperclip /> Attach
        </Button>
      </div>
      <ul className="space-y-1 text-sm">
        {task.documents.map((d) => (
          <li key={d.id} className="flex items-center gap-2">
            <button type="button" onClick={() => openLink(async () => (await tasksApi.openFile(task.id, d.id)).data.url)} className="min-w-0 truncate text-primary hover:underline">
              {d.name}
            </button>
            <span className="shrink-0 text-xs text-muted-foreground">{formatSize(d.size)}</span>
            <Button variant="ghost" size="icon" className="ml-auto size-7" onClick={() => run(() => tasksApi.removeFile(task.id, d.id))} aria-label={`Delete ${d.name}`}>
              <Trash2 className="text-destructive" />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Comments({ task, run }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const onSubmit = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    if (await run(() => tasksApi.comment(task.id, text.trim()))) setText('');
    setBusy(false);
  };
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">Comments and history</h3>
      <ol className="space-y-3 text-sm">
        {task.notes.map((n) => (
          <li key={n.id} className={cn(n.kind === 'comment' && 'rounded-md border bg-muted/30 p-3')}>
            <p className={cn(n.kind === 'activity' && 'text-muted-foreground')}>
              <span className="font-medium text-foreground">{n.by || 'The system'}</span> {n.kind === 'activity' && n.text}
              <span className="ml-1 text-xs text-muted-foreground">{formatDateTime(n.at)}</span>
            </p>
            {n.kind === 'comment' && <p className="mt-1 whitespace-pre-wrap break-words">{n.text}</p>}
          </li>
        ))}
      </ol>
      <form onSubmit={onSubmit} className="space-y-2">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={3000} aria-label="Comment" placeholder="Write a comment" />
        <Button type="submit" size="sm" loading={busy} disabled={!text.trim()}>
          Comment
        </Button>
      </form>
    </section>
  );
}

/** One task in a panel on the right. */
export function TaskDrawer({ id, options, onClose }) {
  const qc = useQueryClient();
  const refresh = useRefreshTasks();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const query = useQuery({ queryKey: ['tasks', 'one', id], queryFn: () => tasksApi.get(id), retry: false });
  const task = query.data?.data;

  /** Every change answers with the whole task. True when it worked. */
  const run = async (action) => {
    try {
      const res = await action();
      qc.setQueryData(['tasks', 'one', id], res);
      refresh();
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    }
  };
  const onDelete = () =>
    confirm({
      title: 'Delete this task?',
      description: task.repeat ? 'Its files and comments go too. It keeps repeating: to stop that, edit the task first.' : 'Its files and comments go too.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          toast.success((await tasksApi.remove(id)).message);
          onClose();
          refresh();
        } catch (err) {
          toast.error(errorMessage(err));
        }
      },
    });

  return (
    <>
      <Dialog open side size="md" onClose={onClose} title={task?.title || 'Task'}>
        <QueryState query={query} what="this task" className="h-96">
          {() => (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-44">
                  <Select aria-label="Status" value={task.status} onChange={(e) => run(() => tasksApi.move(id, { status: e.target.value, afterId: null }))}>
                    {options.statuses.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <PriorityBadge priority={task.priority} />
                <span className="ml-auto flex gap-1">
                  {task.canEdit && (
                    <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                      <Pencil /> Edit
                    </Button>
                  )}
                  {task.canDelete && (
                    <Button variant="ghost" size="icon" onClick={onDelete} aria-label="Delete task">
                      <Trash2 className="text-destructive" />
                    </Button>
                  )}
                </span>
              </div>
              <dl className="space-y-2 text-sm">
                <Row label="Client">{task.client?.name}</Row>
                <Row label="Assigned to">{task.assignees.map((a) => a.name).join(', ')}</Row>
                {task.startDate && <Row label="Starts">{formatDay(task.startDate)}</Row>}
                <Row label="Due">{task.dueDate && <DueDate task={task} />}</Row>
                {task.repeat && (
                  <Row label="Repeats">
                    {TASK_REPEATS[task.repeat]}
                    {task.repeatUntil && ` until ${formatDay(task.repeatUntil)}`}
                  </Row>
                )}
                <Row label="Added">
                  {formatDateTime(task.createdAt)}
                  {task.createdBy && ` by ${task.createdBy}`}
                </Row>
              </dl>
              {task.description && <p className="whitespace-pre-wrap break-words text-sm">{task.description}</p>}
              {task.steps.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    Checklist ({task.checklist.done} of {task.checklist.total} done)
                  </h3>
                  <ul className="space-y-1.5 text-sm">
                    {task.steps.map((s) => (
                      <li key={s.id}>
                        <label className="flex items-start gap-2">
                          <input type="checkbox" checked={s.done} onChange={(e) => run(() => tasksApi.check(id, s.id, e.target.checked))} className="mt-0.5 size-4 accent-primary" />
                          <span className={cn(s.done && 'text-muted-foreground line-through')}>{s.text}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <Files task={task} run={run} />
              <Comments task={task} run={run} />
            </div>
          )}
        </QueryState>
      </Dialog>
      {editing && <TaskFormDialog task={task} options={options} onClose={() => setEditing(false)} onSaved={(res) => qc.setQueryData(['tasks', 'one', id], res)} />}
      {confirm.dialog}
    </>
  );
}
