import { useCallback, useRef, useState, type Ref } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useDraggable } from '@dnd-kit/core';
import { CalendarDays, Flag, Folder, Pencil, Trash2 } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { MagicCard } from '@/components/ui/magic-card';
import type { Status, Todo } from './api';
import { celebrate } from './celebrate';

export type CardActions = {
  edit: (todo: Todo) => void;
  onDelete: (todo: Todo) => void;
  move: (todo: Todo, status: Status, afterSave: () => void, delay?: number) => Promise<void>;
};
type FaceProps = { todo: Todo; project?: string };

export function Card({ todo, moving, project, ref, ...actions }: FaceProps & CardActions & {
  moving: boolean; ref?: Ref<HTMLDivElement>;
}) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: todo.id });
  const attach = useCallback((node: HTMLDivElement | null) => {
    setNodeRef(node);
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  }, [ref, setNodeRef]);

  return (
    <motion.div ref={attach} {...listeners} data-todo-id={todo.id} data-dragging={isDragging}
      className="relative cursor-grab touch-none active:cursor-grabbing"
      layout="position" layoutId={`todo-${todo.id}`}
      initial={moving ? false : { opacity: 0 }} animate={{ opacity: 1 }}
      exit="leave" variants={{
        leave: (visible: Set<number>) => ({
          opacity: 0, transition: { duration: visible.has(todo.id) ? 0 : 0.2 },
        }),
      }}
      transition={{ layout: moving ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 36 } }}>
      <CardFace todo={todo} project={project} actions={actions} />
    </motion.div>
  );
}

export function CardFace({ todo, project, actions }: FaceProps & { actions?: CardActions }) {
  const [pending, setPending] = useState<boolean | null>(null);
  const checked = pending ?? todo.status === 'done';
  const box = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();

  async function toggle(next: boolean) {
    if (!actions || pending !== null) return;
    setPending(next);
    await actions.move(todo, next ? 'done' : 'todo', () => {
      if (next && box.current) celebrate(box.current.getBoundingClientRect());
    }, next && !reduce ? 450 : 0);
    setPending(null);
  }

  return (
    <MagicCard className={`task ${todo.overdue ? 'overdue' : ''}`}
      gradientFrom="#a5fbff" gradientTo="#9c85ff">
      <div className="flex items-center gap-1">
        <span className="priority" data-priority={todo.priority}>
          <Flag size={12} fill="currentColor" /> P{todo.priority}
        </span>
        <button className="icon ml-auto" data-control="edit" aria-label={`編輯「${todo.title}」`}
          onClick={() => actions?.edit(todo)}><Pencil size={15} /></button>
        <button className="icon delete" data-control="delete" aria-label={`刪除「${todo.title}」`}
          onClick={() => actions?.onDelete(todo)}><Trash2 size={15} /></button>
      </div>
      <div className="my-3 flex items-start gap-3">
        <Checkbox ref={box} className="mt-0.5 size-5 rounded-md" data-control="check"
          checked={checked} onCheckedChange={toggle}
          aria-label={`完成「${todo.title}」`} />
        <h3 className="min-w-0">
          <span className={`task-title ${checked ? 'checked' : ''}`}>{todo.title}</span>
        </h3>
      </div>
      <div className="metadata">
        <span className="flex min-w-0 items-center gap-1.5">
          <Folder size={14} className="shrink-0" />
          <span className="wrap-anywhere whitespace-pre-wrap">{project ?? '未分組'}</span>
        </span>
        {todo.dueDate && (
          <time dateTime={todo.dueDate} className="ml-auto flex items-center gap-1.5">
            <CalendarDays size={14} />{todo.dueDate}{todo.overdue && <strong>逾期</strong>}
          </time>
        )}
      </div>
    </MagicCard>
  );
}
