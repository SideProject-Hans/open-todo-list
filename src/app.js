import { readFile } from 'node:fs/promises';
import { isOverdue } from './overdue.js';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
]);

function error(status, message) {
  return Response.json({ error: message }, { status });
}

function readData(db, sort) {
  const order = sort === 'dueDate'
    ? 'dueDate IS NULL, dueDate, priority, id'
    : 'priority, dueDate IS NULL, dueDate, id';
  const projects = db.prepare('SELECT * FROM projects ORDER BY id').all();
  const todos = db.prepare(`SELECT * FROM todos ORDER BY ${order}`).all().map(todo => ({
    ...todo,
    overdue: todo.status !== 'done' && todo.dueDate !== null && isOverdue(todo.dueDate),
  }));
  return Response.json({ projects, todos });
}

function projectFields({ name }) {
  if (typeof name !== 'string' || !name.trim()) throw new RangeError('請輸入專案名稱');
  return { name: name.trim() };
}

function todoFields(db, { title, status = 'todo', priority = 4, dueDate = null, projectId = null }) {
  if (typeof title !== 'string' || !title.trim()) throw new RangeError('請輸入待辦標題');
  if (!['todo', 'doing', 'done'].includes(status)) throw new RangeError('無效的狀態');
  if (![1, 2, 3, 4].includes(priority)) throw new RangeError('優先級必須是 P1 至 P4');
  if (dueDate !== null) isOverdue(dueDate);
  if (projectId !== null && (!Number.isInteger(projectId) ||
      !db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId))) {
    throw new RangeError('找不到指定的專案');
  }
  return { title: title.trim(), status, priority, dueDate, projectId };
}

async function write(db, request, table, id) {
  const { method, headers } = request;
  const notFound = () => error(404, '找不到指定的資源');
  if (method === 'DELETE' && id) {
    const { changes } = db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
    return changes ? new Response(null, { status: 204 }) : notFound();
  }
  if (method !== (id ? 'PATCH' : 'POST')) return notFound();

  const type = headers.get('content-type')?.split(';')[0].trim();
  if (type !== 'application/json') return error(415, '請使用 application/json');
  const body = await request.json();
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new RangeError('請提供 JSON 物件');
  }
  const existing = id && db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (id && !existing) return notFound();

  // 表名由路由限定，欄名只取自驗證函式的固定回傳欄位。
  const input = { ...existing, ...body };
  const fields = table === 'todos' ? todoFields(db, input) : projectFields(input);
  const keys = Object.keys(fields);
  if (id) {
    const sets = keys.map(key => `${key} = ?`).join(', ');
    db.prepare(`UPDATE ${table} SET ${sets} WHERE id = ?`).run(...Object.values(fields), id);
    return new Response(null, { status: 204 });
  }
  const placeholders = keys.map(() => '?').join(', ');
  const result = db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`)
    .run(...Object.values(fields));
  return Response.json({ id: result.lastInsertRowid }, { status: 201 });
}

export function createApp(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS todos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      priority INTEGER NOT NULL,
      dueDate TEXT,
      projectId INTEGER REFERENCES projects(id) ON DELETE SET NULL
    );
  `);

  return async (request) => {
    try {
      const { hostname, pathname, searchParams } = new URL(request.url);
      if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
        return error(403, '只接受本機請求');
      }
      if (request.method === 'GET' && assets.has(pathname)) {
        const [file, type] = assets.get(pathname);
        const content = await readFile(new URL(`../dist/${file}`, import.meta.url));
        return new Response(content, {
          headers: {
            'content-type': `${type}; charset=utf-8`,
            'content-security-policy': "frame-ancestors 'none'",
          },
        });
      }
      if (request.method === 'GET' && pathname === '/api/data') {
        return readData(db, searchParams.get('sort'));
      }
      const route = /^\/api\/(projects|todos)(?:\/(\d+))?$/.exec(pathname);
      if (!route) return error(404, '找不到指定的資源');
      return await write(db, request, route[1], route[2]);
    } catch (cause) {
      if (cause instanceof RangeError) return error(400, cause.message);
      if (cause instanceof SyntaxError) return error(400, 'JSON 格式錯誤');
      console.error(cause);
      return error(500, '伺服器發生錯誤');
    }
  };
}
