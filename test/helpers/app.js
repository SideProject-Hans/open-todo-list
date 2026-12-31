import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../../src/app.js';

export function memoryApp(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  return createApp(db);
}

export function request(handle, path, init, hostname = '127.0.0.1') {
  return handle(new Request(`http://${hostname}:4870${path}`, init));
}

export function requestJson(handle, method, path, body) {
  return request(handle, path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function readData(handle, query = '') {
  const response = await request(handle, `/api/data${query}`);
  assert.equal(response.status, 200);
  return response.json();
}

async function createRecord(handle, path, body) {
  const response = await requestJson(handle, 'POST', path, body);
  assert.equal(response.status, 201, `POST ${path}`);
  const { id } = await response.json();
  assert.ok(Number.isInteger(id), `POST ${path} 必須回傳整數 id`);
  return id;
}

export function createTodo(handle, body) {
  return createRecord(handle, '/api/todos', body);
}

export function createProject(handle, name) {
  return createRecord(handle, '/api/projects', { name });
}
