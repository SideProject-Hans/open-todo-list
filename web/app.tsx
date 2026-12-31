import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CalendarDays, CheckCheck, Flag, Folder, Inbox, LayoutGrid, Pencil, Plus, Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { load, save, remove, type Data, type Fields, type Project, type Sort, type Status, type Todo } from './api';
import { Board } from './board';
import { TodoForm } from './todo-form';

type Filter = 'all' | 'none' | number;
type Editor =
  | { kind: 'todo'; fields: Fields; id?: number }
  | { kind: 'project'; project?: Project }
  | { kind: 'delete'; resource: 'todos' | 'projects'; id: number; name: string };

function readFilter(): Filter {
  const stored = localStorage.getItem('project');
  if (!stored || stored === 'all') return 'all';
  if (stored === 'none') return 'none';
  return Number(stored);
}

function control(todo: Todo | undefined, name: string) {
  return todo && document.querySelector<HTMLElement>(
    `[data-status="${todo.status}"] [data-todo-id="${todo.id}"] [data-control="${name}"]`,
  );
}

function message(error: unknown) {
  return error instanceof Error ? error.message : '操作失敗';
}

export function App() {
  const [data, setData] = useState<Data>({ projects: [], todos: [] });
  const [filter, setFilter] = useState<Filter>(readFilter);
  const [sort, setSort] = useState<Sort>(() => localStorage.getItem('sort') === 'dueDate' ? 'dueDate' : 'priority');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [error, setError] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const focus = useRef<{ id: number; name: string } | null>(null);
  const requestedSort = useRef(sort);
  const latest = useRef<Promise<void> | null>(null);

  const { projects } = data;
  const todos = data.todos.filter(t => filter === 'all' || (t.projectId ?? 'none') === filter);

  function refresh(): Promise<void> {
    const order = requestedSort.current;
    // 舊請求也要等最新資料到達，才可以關閉表單或清除拖曳預覽。
    const request: Promise<void> = load(order).then(next => {
      if (latest.current !== request) return latest.current ?? undefined;
      const active = document.activeElement;
      const card = active?.closest<HTMLElement>('[data-todo-id]');
      if (card && active instanceof HTMLElement && active.dataset.control) {
        focus.current = { id: Number(card.dataset.todoId), name: active.dataset.control };
      }
      setData(next);
      setFilter(current => typeof current === 'number' && !next.projects.some(p => p.id === current)
        ? 'all' : current);
      setSort(order);
      setError('');
    }, cause => {
      if (latest.current !== request) return latest.current ?? undefined;
      throw cause;
    });
    latest.current = request;
    return request;
  }

  useLayoutEffect(() => {
    const target = focus.current;
    if (!target) return;
    focus.current = null;
    const todo = todos.find(t => t.id === target.id);
    (control(todo, target.name) ?? addButton.current)?.focus();
  }, [data]);

  useEffect(() => {
    function reload() {
      if (!document.hidden) refresh().catch(e => setError(message(e)));
    }
    reload();
    document.addEventListener('visibilitychange', reload);
    return () => document.removeEventListener('visibilitychange', reload);
  }, []);

  function choose(value: Filter) {
    setFilter(value);
    localStorage.setItem('project', String(value));
  }

  async function reorder(order: Sort) {
    requestedSort.current = order;
    try {
      await refresh();
      if (requestedSort.current === order) localStorage.setItem('sort', order);
    } catch (cause) {
      requestedSort.current = sort;
      setError(message(cause));
    }
  }

  async function move(todo: Todo, status: Status, afterSave: () => void, delay = 0) {
    try {
      await Promise.all([
        save('todos', todo.id, { status }),
        delay && new Promise(resolve => setTimeout(resolve, delay)),
      ]);
      afterSave();
      await refresh();
    } catch (cause) {
      setError(message(cause));
    }
  }

  function add() {
    const projectId = typeof filter === 'number' ? filter : null;
    setEditor({ kind: 'todo', fields: { title: '', status: 'todo', projectId, priority: 4, dueDate: null } });
  }

  return (
    <div className="workspace">
      <div className="aurora" aria-hidden><div /><div /><div /></div>
      <aside>
        <div className="brand"><span><CheckCheck /></span>Open Todo</div>
        <nav aria-label="專案篩選">
          <button onClick={() => choose('all')} aria-pressed={filter === 'all'}>
            <LayoutGrid />全部
          </button>
          <button onClick={() => choose('none')} aria-pressed={filter === 'none'}>
            <Inbox />未分組
          </button>
          <div className="projects-heading">
            <h2>專案</h2>
            <button className="icon" aria-label="新增專案" title="新增專案"
              onClick={() => setEditor({ kind: 'project' })}><Plus size={18} /></button>
          </div>
          {projects.map(p => (
            <div className="project" key={p.id}>
              <button aria-pressed={filter === p.id} onClick={() => choose(p.id)}>
                <Folder /><span className="wrap-anywhere whitespace-pre-wrap">{p.name}</span>
              </button>
              <button className="icon" aria-label={`重新命名「${p.name}」`}
                onClick={() => setEditor({ kind: 'project', project: p })}><Pencil size={14} /></button>
              <button className="icon delete" aria-label={`刪除專案「${p.name}」`}
                onClick={() => setEditor({ kind: 'delete', resource: 'projects', ...p })}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </nav>
      </aside>
      <main>
        <header className="toolbar">
          <h1>待辦看板</h1>
          <div role="group" aria-label="排序方式" className="sort">
            <button aria-pressed={sort === 'priority'} onClick={() => reorder('priority')}>
              <Flag size={15} />依優先級
            </button>
            <button aria-pressed={sort === 'dueDate'} onClick={() => reorder('dueDate')}>
              <CalendarDays size={15} />依到期日
            </button>
          </div>
          <Button ref={addButton} size="lg" className="primary" onClick={add}>
            <Plus size={18} />新增待辦
          </Button>
        </header>
        {error && <p role="alert">{error}</p>}
        <Board todos={todos} projects={projects} move={move}
          edit={todo => setEditor({ kind: 'todo', fields: todo, id: todo.id })}
          onDelete={t => setEditor({ kind: 'delete', resource: 'todos', id: t.id, name: t.title })} />
      </main>
      {editor && <EditorDialog editor={editor} projects={projects}
        refresh={() => refresh().catch(cause =>
          setError(`修改已成功，但畫面沒有更新，請重新整理頁面：${message(cause)}`))}
        close={() => setEditor(null)}
        destination={() => {
          if (editor.kind === 'delete') return addButton.current ?? true;
          if (editor.kind !== 'todo' || !editor.id) return true;
          const visible = todos.find(t => t.id === editor.id);
          return control(visible, 'edit') ?? addButton.current ?? true;
        }} />}
    </div>
  );
}

function EditorDialog({ editor, projects, close, refresh, destination }: {
  editor: Editor;
  projects: Project[];
  close: () => void;
  refresh: () => Promise<void>;
  destination: () => HTMLElement | boolean;
}) {
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const success = useRef(false);
  const finalFocus = () => success.current ? destination() : true;
  const dialog = {
    open,
    onOpenChange: (next: boolean) => { if (!busy) setOpen(next); },
    onOpenChangeComplete: (next: boolean) => { if (!next) close(); },
  };

  async function submit(operation: () => Promise<Response>) {
    if (busy) return;
    setBusy(true);
    try {
      await operation();
      await refresh();
      success.current = true;
      setOpen(false);
    } catch (cause) {
      setError(message(cause));
      setBusy(false);
    }
  }

  if (editor.kind === 'delete') {
    const project = editor.resource === 'projects';
    return (
      <AlertDialog {...dialog}>
        <AlertDialogContent finalFocus={finalFocus}>
          <AlertDialogTitle>{project ? '刪除專案' : '刪除待辦'}</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere whitespace-pre-wrap">
            確定要刪除「{editor.name}」嗎？{project && '這個專案的待辦會移到「未分組」。'}
          </AlertDialogDescription>
          {error && <p role="alert">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel variant="secondary" disabled={busy}>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy}
              onClick={() => submit(() => remove(editor.resource, editor.id))}>確認刪除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  const title = editor.kind === 'todo'
    ? (editor.id ? '編輯待辦' : '新增待辦')
    : (editor.project ? '重新命名專案' : '新增專案');
  const footer = (
    <>
      {error && <p role="alert">{error}</p>}
      <DialogFooter className="mt-6">
        <Button variant="secondary" type="button" disabled={busy} onClick={() => setOpen(false)}>取消</Button>
        <Button className="primary" type="submit" disabled={busy}>儲存</Button>
      </DialogFooter>
    </>
  );

  return (
    <Dialog {...dialog}>
      <DialogContent finalFocus={finalFocus}>
        <DialogTitle>{title}</DialogTitle>
        {editor.kind === 'todo' ? (
          <TodoForm initial={editor.fields} projects={projects}
            onSave={fields => submit(() => save('todos', editor.id, fields))}>
            {footer}
          </TodoForm>
        ) : (
          <form onSubmit={event => {
            event.preventDefault();
            const name = new FormData(event.currentTarget).get('name');
            submit(() => save('projects', editor.project?.id, { name }));
          }}>
            <Label htmlFor="name">專案名稱</Label>
            <Input name="name" id="name" defaultValue={editor.project?.name} />
            {footer}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
