import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from './app.js';

const port = 4870;
const dbPath = process.argv[2] ?? join(homedir(), '.open-todo-list', 'todos.db');
mkdirSync(dirname(dbPath), { recursive: true });
const handle = createApp(new DatabaseSync(dbPath));

createServer(async (req, res) => {
  let response;
  try {
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) body += chunk;
    response = await handle(new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers: { 'content-type': req.headers['content-type'] ?? '' },
      body: body || undefined,
    }));
  } catch {
    response = Response.json({ error: '無效的請求' }, { status: 400 });
  }
  res.writeHead(response.status, Object.fromEntries(response.headers))
    .end(Buffer.from(await response.arrayBuffer()));
}).listen(port, '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${port}（資料：${dbPath}）`);
});
