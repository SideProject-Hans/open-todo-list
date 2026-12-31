import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProject, createTodo, memoryApp, readData, request, requestJson } from './helpers/app.js';

const pastDueDate = '2000-01-01';
const futureDueDate = '9999-12-31';

function fixClock(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 15, 12) });
}

async function readTodo(handle, id) {
  const { todos } = await readData(handle);
  const todo = todos.find((item) => item.id === id);
  assert.ok(todo, `找不到待辦 ${id}`);
  return todo;
}

async function createSortableTodos(handle) {
  for (const [title, priority, dueDate] of [
    ['A', 4, '2030-01-01'],
    ['B', 3, null],
    ['C', 1, '2030-02-01'],
    ['D', 1, '2030-01-01'],
    ['E', 1, null],
    ['F', 1, '2030-01-01'],
    ['G', 2, '2029-01-01'],
  ]) {
    await createTodo(handle, { title, priority, dueDate });
  }
}

async function assertRejectedCreates(handle, bodies) {
  const before = await readData(handle);
  for (const body of bodies) {
    const response = await requestJson(handle, 'POST', '/api/todos', body);
    const example = JSON.stringify(body);
    assert.equal(response.status, 400, example);
    assert.deepEqual(await readData(handle), before, example);
  }
}

test('只填標題時使用預設值並去除標題前後空白', async (t) => {
  const handle = memoryApp(t);
  const id = await createTodo(handle, { title: '  買牛奶  ' });

  const { todos } = await readData(handle);
  assert.deepEqual(todos, [{
    id, title: '買牛奶', status: 'todo', priority: 4, dueDate: null, projectId: null, overdue: false,
  }]);
});

test('新增待辦時可指定所有欄位', async (t) => {
  fixClock(t);
  const handle = memoryApp(t);
  const projectId = await createProject(handle, '工作');
  const fields = { title: '寫報告', status: 'doing', priority: 1, dueDate: futureDueDate, projectId };

  const id = await createTodo(handle, fields);
  assert.deepEqual(await readTodo(handle, id), { id, ...fields, overdue: false });
});

test('新增待辦時忽略 id 和 overdue 與未知欄位', async (t) => {
  const handle = memoryApp(t);
  const id = await createTodo(handle, {
    title: '買牛奶', id: 999, overdue: true, color: 'red',
  });

  assert.notEqual(id, 999);
  const todo = await readTodo(handle, id);
  assert.equal(todo.title, '買牛奶');
  assert.equal(todo.overdue, false);
  assert.equal(Object.hasOwn(todo, 'color'), false);
});

test('修改標題時去除前後空白', async (t) => {
  const handle = memoryApp(t);
  const id = await createTodo(handle, { title: '舊標題' });

  const response = await requestJson(handle, 'PATCH', `/api/todos/${id}`, { title: '  新標題  ' });

  assert.equal(response.status, 204);
  assert.equal((await readTodo(handle, id)).title, '新標題');
});

test('只修改狀態時其他欄位不變', async (t) => {
  fixClock(t);
  const handle = memoryApp(t);
  const projectId = await createProject(handle, '工作');
  const id = await createTodo(handle, {
    title: '寫報告', status: 'doing', priority: 2, dueDate: futureDueDate, projectId,
  });
  const before = await readTodo(handle, id);

  const response = await requestJson(handle, 'PATCH', `/api/todos/${id}`, { status: 'done' });

  assert.equal(response.status, 204);
  assert.deepEqual(await readTodo(handle, id), { ...before, status: 'done' });
});

test('可清除到期日並移出專案', async (t) => {
  const handle = memoryApp(t);
  const projectId = await createProject(handle, '工作');
  const id = await createTodo(handle, { title: '寫報告', dueDate: futureDueDate, projectId });

  const response = await requestJson(handle, 'PATCH', `/api/todos/${id}`, {
    dueDate: null, projectId: null,
  });

  assert.equal(response.status, 204);
  const todo = await readTodo(handle, id);
  assert.equal(todo.dueDate, null);
  assert.equal(todo.projectId, null);
});

test('修改內容帶有別筆待辦的 id 時只改指定的那一筆', async (t) => {
  const handle = memoryApp(t);
  const firstId = await createTodo(handle, { title: '甲' });
  const secondId = await createTodo(handle, { title: '乙' });
  const first = await readTodo(handle, firstId);
  const second = await readTodo(handle, secondId);

  const response = await requestJson(handle, 'PATCH', `/api/todos/${firstId}`, {
    id: secondId, title: '新標題',
  });

  assert.equal(response.status, 204);
  assert.deepEqual(await readTodo(handle, firstId), { ...first, title: '新標題' });
  assert.deepEqual(await readTodo(handle, secondId), second);
});

test('修改待辦時忽略 overdue 與未知欄位', async (t) => {
  const handle = memoryApp(t);
  const id = await createTodo(handle, { title: '寫報告', status: 'todo', dueDate: null });
  const before = await readTodo(handle, id);

  const response = await requestJson(handle, 'PATCH', `/api/todos/${id}`, {
    status: 'doing', overdue: true, color: 'red',
  });

  assert.equal(response.status, 204);
  const todo = await readTodo(handle, id);
  assert.equal(Object.hasOwn(todo, 'color'), false);
  assert.deepEqual(todo, { ...before, status: 'doing', overdue: false });
});

test('空的修改內容不改變待辦', async (t) => {
  fixClock(t);
  const handle = memoryApp(t);
  const projectId = await createProject(handle, '工作');
  const id = await createTodo(handle, {
    title: '寫報告', status: 'doing', priority: 2, dueDate: pastDueDate, projectId,
  });
  const before = await readTodo(handle, id);

  const response = await requestJson(handle, 'PATCH', `/api/todos/${id}`, {});

  assert.equal(response.status, 204);
  assert.deepEqual(await readTodo(handle, id), before);
});

test('刪除後讀不到該待辦', async (t) => {
  const handle = memoryApp(t);
  const firstId = await createTodo(handle, { title: '甲' });
  const secondId = await createTodo(handle, { title: '乙' });
  const second = await readTodo(handle, secondId);

  const response = await request(handle, `/api/todos/${firstId}`, { method: 'DELETE' });

  assert.equal(response.status, 204);
  assert.deepEqual((await readData(handle)).todos, [second]);
});

test('修改或刪除不存在的待辦時回傳 404', async (t) => {
  const handle = memoryApp(t);
  const id = await createTodo(handle, { title: '甲' });
  const path = `/api/todos/${id}`;
  assert.equal((await request(handle, path, { method: 'DELETE' })).status, 204);

  assert.equal((await requestJson(handle, 'PATCH', path, { title: '有效標題' })).status, 404);
  assert.equal((await request(handle, path, { method: 'DELETE' })).status, 404);
});

test('刪除最新的待辦後再新增會得到不同的 id', async (t) => {
  const handle = memoryApp(t);
  const firstId = await createTodo(handle, { title: '甲' });
  const deleted = await request(handle, `/api/todos/${firstId}`, { method: 'DELETE' });
  assert.equal(deleted.status, 204);

  const secondId = await createTodo(handle, { title: '乙' });
  assert.notEqual(secondId, firstId);
});

test('未完成且到期日已過的待辦標示為逾期', async (t) => {
  fixClock(t);
  const handle = memoryApp(t);
  const todoId = await createTodo(handle, { title: '甲', status: 'todo', dueDate: pastDueDate });
  const doingId = await createTodo(handle, { title: '乙', status: 'doing', dueDate: pastDueDate });

  assert.equal((await readTodo(handle, todoId)).overdue, true);
  assert.equal((await readTodo(handle, doingId)).overdue, true);
});

test('逾期的待辦完成後不再標示逾期', async (t) => {
  fixClock(t);
  const handle = memoryApp(t);
  const id = await createTodo(handle, { title: '甲', dueDate: pastDueDate });
  assert.equal((await readTodo(handle, id)).overdue, true);

  const response = await requestJson(handle, 'PATCH', `/api/todos/${id}`, { status: 'done' });

  assert.equal(response.status, 204);
  const todo = await readTodo(handle, id);
  assert.equal(todo.status, 'done');
  assert.equal(todo.dueDate, pastDueDate);
  assert.equal(todo.overdue, false);
});

test('尚未到期或沒有到期日的待辦不算逾期', async (t) => {
  fixClock(t);
  const handle = memoryApp(t);
  const futureId = await createTodo(handle, { title: '甲', status: 'todo', dueDate: futureDueDate });
  const noDateId = await createTodo(handle, { title: '乙', status: 'todo', dueDate: null });

  assert.equal((await readTodo(handle, futureId)).overdue, false);
  assert.equal((await readTodo(handle, noDateId)).overdue, false);
});

test('依優先級排序時同級的再依到期日排列', async (t) => {
  const handle = memoryApp(t);
  await createSortableTodos(handle);

  const { todos } = await readData(handle, '?sort=priority');
  assert.deepEqual(todos.map(({ title }) => title), ['D', 'F', 'C', 'E', 'G', 'B', 'A']);
});

test('依到期日排序時同一天的再依優先級排列', async (t) => {
  const handle = memoryApp(t);
  await createSortableTodos(handle);

  const { todos } = await readData(handle, '?sort=dueDate');
  assert.deepEqual(todos.map(({ title }) => title), ['G', 'D', 'F', 'A', 'C', 'E', 'B']);
});

test('未指定或無法辨識的排序方式視為依優先級', async (t) => {
  const handle = memoryApp(t);
  await createTodo(handle, { title: '甲', priority: 2, dueDate: '2029-01-01' });
  await createTodo(handle, { title: '乙', priority: 1, dueDate: '2030-01-01' });

  for (const query of ['', '?sort=unknown']) {
    const { todos } = await readData(handle, query);
    assert.deepEqual(todos.map(({ title }) => title), ['乙', '甲'], query || '未指定排序');
  }
});

test('新增時標題無效會被拒絕', async (t) => {
  const handle = memoryApp(t);
  await assertRejectedCreates(handle, [{}, { title: '' }, { title: '   ' }, { title: 123 }, { title: null }]);
});

test('新增時狀態無效會被拒絕', async (t) => {
  const handle = memoryApp(t);
  await assertRejectedCreates(handle, ['x', '', null].map((status) => ({ title: '有效標題', status })));
});

test('新增時優先級無效會被拒絕', async (t) => {
  const handle = memoryApp(t);
  await assertRejectedCreates(handle, [0, 5, 1.5, '1', null].map((priority) => ({ title: '有效標題', priority })));
});

test('新增時到期日無效會被拒絕', async (t) => {
  const handle = memoryApp(t);
  const dates = ['', '2026-02-29', '2026/01/15', 20260115];
  await assertRejectedCreates(handle, dates.map((dueDate) => ({ title: '有效標題', dueDate })));
});

test('新增時專案無效會被拒絕', async (t) => {
  const handle = memoryApp(t);
  const existingId = await createProject(handle, '工作');
  const invalidIds = [existingId + 1, String(existingId), 1.5, {}];
  await assertRejectedCreates(handle, invalidIds.map((projectId) => ({ title: '有效標題', projectId })));
});

test('修改時只要有一個欄位無效就完全不修改', async (t) => {
  fixClock(t);
  const handle = memoryApp(t);
  const projectId = await createProject(handle, '工作');
  const id = await createTodo(handle, {
    title: '舊標題', status: 'doing', priority: 2, dueDate: futureDueDate, projectId,
  });
  const before = await readData(handle);

  for (const body of [
    { title: '新標題', status: 'x' },
    { title: '新標題', priority: 5 },
    { title: '新標題', dueDate: '2026-02-29' },
    { title: '新標題', projectId: projectId + 1 },
    { title: '   ' },
  ]) {
    const response = await requestJson(handle, 'PATCH', `/api/todos/${id}`, body);
    const example = JSON.stringify(body);
    assert.equal(response.status, 400, example);
    assert.deepEqual(await readData(handle), before, example);
  }
});
