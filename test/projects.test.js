import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProject, createTodo, memoryApp, readData, request, requestJson } from './helpers/app.js';

test('新增專案後讀到去除空白的名稱', async (t) => {
  const handle = memoryApp(t);
  const id = await createProject(handle, '  工作  ');

  assert.deepEqual((await readData(handle)).projects, [{ id, name: '工作' }]);
});

test('新增與修改專案時忽略 id 與未知欄位', async (t) => {
  const handle = memoryApp(t);
  const created = await requestJson(handle, 'POST', '/api/projects', {
    name: '工作', id: 999, color: 'red',
  });

  assert.equal(created.status, 201);
  const { id } = await created.json();
  assert.ok(Number.isInteger(id));
  assert.notEqual(id, 999);
  assert.deepEqual((await readData(handle)).projects, [{ id, name: '工作' }]);

  const updated = await requestJson(handle, 'PATCH', `/api/projects/${id}`, {
    name: '公司', color: 'blue',
  });

  assert.equal(updated.status, 204);
  assert.deepEqual((await readData(handle)).projects, [{ id, name: '公司' }]);
});

test('專案依建立順序列出', async (t) => {
  const handle = memoryApp(t);
  for (const name of ['乙', '甲', '丙']) {
    await createProject(handle, name);
  }

  const { projects } = await readData(handle);
  assert.deepEqual(projects.map(({ name }) => name), ['乙', '甲', '丙']);
});

test('專案改名後待辦仍屬於同一個專案', async (t) => {
  const handle = memoryApp(t);
  const id = await createProject(handle, '工作');
  const todoId = await createTodo(handle, { title: '寫報告', projectId: id });

  const response = await requestJson(handle, 'PATCH', `/api/projects/${id}`, { name: '  公司  ' });

  assert.equal(response.status, 204);
  const { projects, todos } = await readData(handle);
  assert.deepEqual(projects, [{ id, name: '公司' }]);
  assert.equal(todos.find((todo) => todo.id === todoId)?.projectId, id);
});

test('修改內容帶有別的專案 id 時只改指定的專案', async (t) => {
  const handle = memoryApp(t);
  const firstId = await createProject(handle, '甲');
  const secondId = await createProject(handle, '乙');

  const response = await requestJson(handle, 'PATCH', `/api/projects/${firstId}`, {
    id: secondId, name: '丙',
  });

  assert.equal(response.status, 204);
  assert.deepEqual((await readData(handle)).projects, [
    { id: firstId, name: '丙' },
    { id: secondId, name: '乙' },
  ]);
});

test('空的修改內容不改變專案', async (t) => {
  const handle = memoryApp(t);
  const id = await createProject(handle, '工作');

  const response = await requestJson(handle, 'PATCH', `/api/projects/${id}`, {});

  assert.equal(response.status, 204);
  assert.deepEqual((await readData(handle)).projects, [{ id, name: '工作' }]);
});

test('刪除專案後其待辦保留並改為未分組', async (t) => {
  const handle = memoryApp(t);
  const firstProjectId = await createProject(handle, '甲');
  const secondProjectId = await createProject(handle, '乙');
  const firstTodoId = await createTodo(handle, {
    title: '第一筆', status: 'done', priority: 2, dueDate: '2000-01-01', projectId: firstProjectId,
  });
  const secondTodoId = await createTodo(handle, { title: '第二筆', projectId: secondProjectId });
  const before = (await readData(handle)).todos;
  const firstTodo = before.find(({ id }) => id === firstTodoId);
  const secondTodo = before.find(({ id }) => id === secondTodoId);
  assert.equal(firstTodo?.projectId, firstProjectId);
  assert.equal(secondTodo?.projectId, secondProjectId);

  const response = await request(handle, `/api/projects/${firstProjectId}`, { method: 'DELETE' });

  assert.equal(response.status, 204);
  const { projects, todos } = await readData(handle);
  assert.deepEqual(projects, [{ id: secondProjectId, name: '乙' }]);
  assert.equal(todos.length, 2);
  assert.deepEqual(todos.find(({ id }) => id === firstTodoId), { ...firstTodo, projectId: null });
  assert.deepEqual(todos.find(({ id }) => id === secondTodoId), secondTodo);
});

test('修改或刪除不存在的專案時回傳 404', async (t) => {
  const handle = memoryApp(t);
  const id = await createProject(handle, '工作');
  const path = `/api/projects/${id}`;
  assert.equal((await request(handle, path, { method: 'DELETE' })).status, 204);

  assert.equal((await requestJson(handle, 'PATCH', path, { name: '公司' })).status, 404);
  assert.equal((await request(handle, path, { method: 'DELETE' })).status, 404);
});

test('刪除最新的專案後再新增會得到不同的 id', async (t) => {
  const handle = memoryApp(t);
  const firstId = await createProject(handle, '甲');
  const deleted = await request(handle, `/api/projects/${firstId}`, { method: 'DELETE' });
  assert.equal(deleted.status, 204);

  const secondId = await createProject(handle, '乙');
  assert.notEqual(secondId, firstId);
});

test('新增專案時名稱無效會被拒絕', async (t) => {
  const handle = memoryApp(t);
  const id = await createProject(handle, '工作');

  for (const body of [{}, { name: '' }, { name: '   ' }, { name: 123 }, { name: null }]) {
    const response = await requestJson(handle, 'POST', '/api/projects', body);
    const example = JSON.stringify(body);
    assert.equal(response.status, 400, example);
    assert.deepEqual((await readData(handle)).projects, [{ id, name: '工作' }], example);
  }
});

test('專案改名時名稱無效會保留原名', async (t) => {
  const handle = memoryApp(t);
  const id = await createProject(handle, '工作');

  for (const name of ['', '   ', 123, null]) {
    const response = await requestJson(handle, 'PATCH', `/api/projects/${id}`, { name });
    const example = JSON.stringify(name);
    assert.equal(response.status, 400, example);
    assert.deepEqual((await readData(handle)).projects, [{ id, name: '工作' }], example);
  }
});
