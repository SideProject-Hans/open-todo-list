import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { statuses, type Fields, type Project } from './api';

type Props = {
  initial: Fields;
  projects: Project[];
  onSave: (fields: Fields) => void;
  children: React.ReactNode;
};

function SelectField<T extends string | number | null>({ id, label, items, value, onChange }: {
  id: string;
  label: string;
  items: ReadonlyArray<{ label: string; value: T }>;
  value: T;
  onChange: (value: T | null) => void;
}) {
  return (
    <div className="min-w-0">
      <Label htmlFor={id}>{label}</Label>
      <Select<T> items={items} value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue className="truncate" />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {items.map(item => (
            <SelectItem key={String(item.value)} value={item.value}>{item.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function TodoForm({ initial, projects, onSave, children }: Props) {
  const [status, setStatus] = useState(initial.status);
  const [priority, setPriority] = useState(initial.priority);
  const [projectId, setProject] = useState(initial.projectId);

  return (
    <form onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      onSave({
        title: String(data.get('title')), dueDate: String(data.get('dueDate')) || null,
        status, priority, projectId,
      });
    }}>
      <Label htmlFor="title">標題</Label>
      <Input id="title" name="title" defaultValue={initial.title} placeholder="輸入待辦事項" />
      <div className="my-5 grid grid-cols-2 gap-4">
        <SelectField id="status" label="狀態" value={status} items={statuses}
          onChange={v => v && setStatus(v)} />
        <SelectField id="priority" label="優先級" value={priority}
          items={[1, 2, 3, 4].map(value => ({ value, label: 'P' + value }))}
          onChange={v => v && setPriority(v)} />
      </div>
      <SelectField id="project" label="專案" value={projectId} onChange={setProject}
        items={[{ label: '未分組', value: null }, ...projects.map(p => ({ value: p.id, label: p.name }))]} />
      <div className="mt-5">
        <Label htmlFor="dueDate">到期日</Label>
        <Input id="dueDate" type="date" name="dueDate" defaultValue={initial.dueDate ?? ''} />
      </div>
      {children}
    </form>
  );
}
