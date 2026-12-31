import { useState } from 'react';
import {
  DndContext, DragOverlay, PointerSensor, defaultDropAnimationSideEffects, pointerWithin,
  useDroppable, useSensor, useSensors, type DragEndEvent, type DropAnimation,
} from '@dnd-kit/core';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CircleDashed, CircleDot, CircleCheck } from 'lucide-react';
import { statuses, type Data, type Status, type Todo } from './api';
import { Card, CardFace, type CardActions } from './card';
import { RollingNumber } from './rolling-number';
import { celebrate } from './celebrate';

const icons = { todo: CircleDashed, doing: CircleDot, done: CircleCheck };
const timing = { duration: 300, easing: 'cubic-bezier(0.18, 0.67, 0.6, 1.22)' };
const hideCard = defaultDropAnimationSideEffects({ className: { active: 'dropping' } });
const dropAnimation: DropAnimation = {
  ...timing,
  sideEffects(args) {
    const cleanup = hideCard(args);
    const copy = args.dragOverlay.node.querySelector('.lifted');
    if (copy) {
      copy.animate([{ transform: getComputedStyle(copy).transform }, { transform: 'none' }],
        { ...timing, fill: 'forwards' });
    }
    return cleanup;
  },
};

type Preview = { id: number; status: Status };

export function Board({ todos, projects, ...actions }: Data & CardActions) {
  const reduce = useReducedMotion();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const [dragging, setDragging] = useState<Todo | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const visible = new Set(todos.map(t => t.id));
  const names = new Map(projects.map(p => [p.id, p.name]));
  const projectName = (t: Todo) => t.projectId ? names.get(t.projectId) : undefined;

  function cancel() {
    setDragging(null);
    setPreview(null);
  }

  async function drop({ active, over }: DragEndEvent) {
    const rect = active.rect.current.translated;
    const status = over?.id as Status | undefined;
    if (!dragging || !status || status === dragging.status) return cancel();
    setDragging(null);
    setPreview({ id: dragging.id, status });
    await actions.move(dragging, status, () => {
      if (rect && status === 'done') celebrate(rect);
    });
    setPreview(null);
  }

  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin}
      onDragStart={({ active }) => setDragging(todos.find(t => t.id === active.id) ?? null)}
      onDragOver={({ active, over }) => setPreview(over ? {
        id: Number(active.id), status: over.id as Status,
      } : null)}
      onDragCancel={cancel} onDragEnd={drop}>
      <div className="board">
        {statuses.map(({ value, label }) => (
          <Column key={value} status={value} label={label}
            count={todos.filter(t => t.status === value).length}>
            <AnimatePresence mode="popLayout" initial={false} custom={visible}>
              {todos.filter(t => (preview?.id === t.id ? preview.status : t.status) === value)
                .map(todo => (
                  <Card key={todo.id} todo={todo} project={projectName(todo)}
                    moving={dragging?.id === todo.id || preview?.id === todo.id} {...actions} />
                ))}
            </AnimatePresence>
          </Column>
        ))}
      </div>
      <DragOverlay dropAnimation={reduce ? null : dropAnimation}>
        {/* dnd-kit 量測第一層子元素，傾斜與縮放只套在內層。 */}
        {dragging && (
          <div aria-hidden inert>
            <motion.div className="lifted" initial={{ rotate: 0, scale: 1 }}
              animate={reduce ? {} : { rotate: 3, scale: 1.04 }}>
              <CardFace todo={dragging} project={projectName(dragging)} />
            </motion.div>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

function Column({ status, label, count, children }: {
  status: Status; label: string; count: number; children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const Icon = icons[status];
  return (
    <section ref={setNodeRef} data-status={status} className={isOver ? 'column over' : 'column'}>
      <header className="flex items-center gap-2.5">
        <Icon size={19} />
        <h2 className="font-semibold">{label}</h2>
        <span className="count"><RollingNumber value={count} /></span>
      </header>
      <div className="stack">{children}</div>
    </section>
  );
}
