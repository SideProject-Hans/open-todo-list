export const statuses = [
  { value: 'todo', label: '待辦' },
  { value: 'doing', label: '進行中' },
  { value: 'done', label: '完成' },
] as const;

export type Status = typeof statuses[number]['value'];
export type Sort = 'priority' | 'dueDate';
export type Project = { id: number; name: string };
export type Fields = {
  title: string;
  status: Status;
  priority: number;
  dueDate: string | null;
  projectId: number | null;
};
export type Todo = Fields & { id: number; overdue: boolean };
export type Data = { projects: Project[]; todos: Todo[] };

async function request(path: string, method = 'GET', body?: object) {
  const response = await fetch('/api/' + path, {
    method,
    headers: body && { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => { throw new Error('無法連線到 server'); });
  if (!response.ok) throw new Error((await response.json()).error);
  return response;
}

export async function load(sort: Sort): Promise<Data> {
  return (await request('data?sort=' + sort)).json();
}

export function save(resource: 'todos' | 'projects', id: number | undefined, fields: object) {
  return id ? request(`${resource}/${id}`, 'PATCH', fields) : request(resource, 'POST', fields);
}

export function remove(resource: 'todos' | 'projects', id: number) {
  return request(`${resource}/${id}`, 'DELETE');
}
