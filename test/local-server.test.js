import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { createProject, createTodo, memoryApp, readData, request, requestJson } from './helpers/app.js';

async function assertError(response, status) {
  assert.equal(response.status, status);
  const body = await response.json();
  assert.ok(body !== null && typeof body === 'object' && !Array.isArray(body));
  assert.equal(typeof body.error, 'string');
  assert.ok(body.error.trim().length > 0);
}

async function assertRejectedWrites(handle, status, requestBodies) {
  const projectId = await createProject(handle, '工作');
  const todoId = await createTodo(handle, { title: '原標題', projectId });
  const before = await readData(handle);
  const operations = [
    ['POST', '/api/todos', { title: '新待辦' }],
    ['PATCH', `/api/todos/${todoId}`, { title: '新標題' }],
    ['POST', '/api/projects', { name: '新專案' }],
    ['PATCH', `/api/projects/${projectId}`, { name: '新名稱' }],
  ];

  for (const [method, path, validBody] of operations) {
    for (const { label, headers, body } of requestBodies(validBody)) {
      const response = await request(handle, path, { method, headers, body });
      const example = `${method} ${path} (${label})`;
      assert.equal(response.status, status, example);
      assert.deepEqual(await readData(handle), before, example);
    }
  }
}

test('用同一個資料檔重新啟動後資料都還在', async (t) => {
  mkdirSync('.tmp', { recursive: true });
  const dir = mkdtempSync(join('.tmp', 'todo-app-test-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const dbPath = join(dir, 'todos.db');

  let before;
  const db = new DatabaseSync(dbPath);
  try {
    const handle = createApp(db);
    const projectId = await createProject(handle, '工作');
    const todoId = await createTodo(handle, {
      title: '寫報告', status: 'done', priority: 2, dueDate: '2000-01-01', projectId,
    });
    before = await readData(handle);
    assert.deepEqual(before, {
      projects: [{ id: projectId, name: '工作' }],
      todos: [{
        id: todoId, title: '寫報告', status: 'done', priority: 2, dueDate: '2000-01-01', projectId,
        overdue: false,
      }],
    });
  } finally {
    db.close();
  }

  const reopenedDb = new DatabaseSync(dbPath);
  try {
    assert.deepEqual(await readData(createApp(reopenedDb)), before);
  } finally {
    reopenedDb.close();
  }
});

test('可取得看板的頁面與程式和樣式', async (t) => {
  const handle = memoryApp(t);

  for (const [path, contentType] of [
    ['/', 'text/html; charset=utf-8'],
    ['/app.js', 'text/javascript; charset=utf-8'],
    ['/style.css', 'text/css; charset=utf-8'],
  ]) {
    const response = await request(handle, path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type'), contentType, path);
    assert.ok((await response.text()).trim().length > 0, `${path} 必須有內容`);
  }
});

test('讀取看板以外的檔案時回傳 404', async (t) => {
  const handle = memoryApp(t);

  // Request 會正規化 /../package.json。保留規格原例與獨立的編碼路徑案例。
  for (const path of ['/package.json', '/src/app.js', '/../package.json', '/..%2fpackage.json']) {
    assert.equal((await request(handle, path)).status, 404, path);
  }
});

test('用 127.0.0.1 或 localhost 都能讀取資料', async (t) => {
  const handle = memoryApp(t);

  for (const hostname of ['127.0.0.1', 'localhost']) {
    const response = await request(handle, '/api/data', undefined, hostname);
    assert.equal(response.status, 200, hostname);
  }
});

test('其他主機名稱的請求回傳 403 且資料不變', async (t) => {
  const handle = memoryApp(t);
  const before = await readData(handle);
  const hostname = 'evil.example';

  for (const path of ['/', '/api/data']) {
    assert.equal((await request(handle, path, undefined, hostname)).status, 403, path);
  }
  const response = await request(handle, '/api/todos', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '買牛奶' }),
  }, hostname);
  assert.equal(response.status, 403);
  assert.deepEqual(await readData(handle), before);
});

test('回應不允許其他網站跨來源存取', async (t) => {
  const handle = memoryApp(t);
  const origin = 'http://evil.example';

  const read = await request(handle, '/api/data', { headers: { origin } });
  assert.equal(read.headers.has('access-control-allow-origin'), false);

  const preflight = await request(handle, '/api/todos', {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type',
    },
  });
  assert.equal(preflight.status, 404);
  assert.equal(preflight.headers.has('access-control-allow-origin'), false);
});

test('看板頁面的回應標頭禁止任何網頁嵌入', async (t) => {
  const handle = memoryApp(t);

  for (const hostname of ['127.0.0.1', 'localhost']) {
    const response = await request(handle, '/', undefined, hostname);
    assert.equal(response.status, 200, hostname);
    assert.equal(response.headers.get('content-security-policy'), "frame-ancestors 'none'", hostname);
  }
});

test('媒體類型不是 JSON 時回傳 415 且資料不變', async (t) => {
  const handle = memoryApp(t);

  await assertRejectedWrites(handle, 415, (validBody) => {
    const json = JSON.stringify(validBody);
    return [
      ...['text/plain', 'text/plain; application/json', 'application/x-www-form-urlencoded', ''].map(
        (type) => ({ label: JSON.stringify(type), headers: { 'content-type': type }, body: json }),
      ),
      // 位元組內文保留有效 JSON，同時避免 Request 自動補上 Content-Type。
      { label: '缺少 Content-Type', body: new TextEncoder().encode(json) },
    ];
  });
});

test('媒體類型是 JSON 且帶有參數時正常處理', async (t) => {
  const handle = memoryApp(t);
  const response = await request(handle, '/api/todos', {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ title: '買牛奶' }),
  });

  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.ok(Number.isInteger(id));
  const { todos } = await readData(handle);
  assert.equal(todos.find((todo) => todo.id === id)?.title, '買牛奶');
});

test('JSON 格式錯誤時回傳 400 且資料不變', async (t) => {
  const handle = memoryApp(t);
  const headers = { 'content-type': 'application/json' };

  await assertRejectedWrites(handle, 400, () => ['{', ''].map(
    (body) => ({ label: JSON.stringify(body), headers, body }),
  ));
});

test('JSON 內容不是物件時回傳 400 且資料不變', async (t) => {
  const handle = memoryApp(t);
  const headers = { 'content-type': 'application/json' };

  await assertRejectedWrites(handle, 400, () => ['null', '[]', '123', '"x"'].map(
    (body) => ({ label: body, headers, body }),
  ));
});

test('每一種錯誤都附上說明文字', async (t) => {
  const handle = memoryApp(t);
  const id = await createTodo(handle, { title: '將刪除的待辦' });
  const path = `/api/todos/${id}`;
  assert.equal((await request(handle, path, { method: 'DELETE' })).status, 204);

  await assertError(await requestJson(handle, 'POST', '/api/todos', { title: '   ' }), 400);
  await assertError(await request(handle, '/api/data', undefined, 'evil.example'), 403);
  await assertError(await request(handle, path, { method: 'DELETE' }), 404);
  await assertError(await request(handle, '/api/todos', {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify({ title: '買牛奶' }),
  }), 415);
});

test('不存在的路徑或不支援的方法回傳 404', async (t) => {
  const handle = memoryApp(t);
  const id = await createTodo(handle, { title: '甲' });

  for (const [method, path] of [
    ['GET', '/api/unknown'],
    ['GET', '/api/todos'],
    ['PUT', `/api/todos/${id}`],
    ['DELETE', '/api/todos/abc'],
  ]) {
    assert.equal((await request(handle, path, { method })).status, 404, `${method} ${path}`);
  }
});

test('資料檔無法使用時回傳 500', async () => {
  const db = new DatabaseSync(':memory:');
  let handle;
  try {
    handle = createApp(db);
  } finally {
    db.close();
  }

  await assertError(await request(handle, '/api/data'), 500);
});
