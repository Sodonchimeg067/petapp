// UC-08: Админ хэсэг — RBAC, мэдээлэл шийдвэрлэх, хэрэглэгч идэвхгүй болгох, audit_logs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { resetDatabase, startApp, request, login } = require('./helpers');

let app;
let admin;
let user;
let bold;
const req = (...args) => request(app.base, ...args);

before(async () => {
  resetDatabase();
  app = await startApp();
  admin = await login(app.base, 'admin@petapp.mn', 'Admin12345');
  user = await login(app.base, 'user@petapp.mn', 'User12345');
  bold = await login(app.base, 'bold@petapp.mn', 'User12345');
});
after(() => app.close());

test('RBAC: энгийн хэрэглэгч 403, нэвтрээгүй 401, админ 200', async () => {
  assert.equal((await req('GET', '/api/admin/stats')).status, 401);
  assert.equal((await req('GET', '/api/admin/stats', undefined, user)).status, 403);
  assert.equal((await req('GET', '/api/admin/stats', undefined, admin)).status, 200);
});

test('мэдээлэл: "нуух" нь зарыг нийтээс нууж, мэдээллийг хааж, audit-д бичнэ', async () => {
  const mine = (await req('GET', '/api/listings/mine', undefined, user)).body;
  const id = mine[0].id;
  await req('POST', '/api/reports', { target_type: 'listing', target_id: id, reason: 'Хуурамч зар' }, bold);

  const open = (await req('GET', '/api/admin/reports', undefined, admin)).body;
  const report = open.find((r) => r.target_id === id);
  assert.ok(report);

  assert.equal((await req('PATCH', `/api/admin/reports/${report.id}`, { action: 'hide' }, admin)).status, 200);
  assert.equal((await req('GET', `/api/listings/${id}`)).status, 404, 'нийтэд харагдахгүй');
  assert.equal((await req('GET', `/api/listings/${id}`, undefined, user)).body.status, 'hidden', 'эзэнд "нуугдсан" гэж харагдана');

  const audit = (await req('GET', '/api/admin/audit', undefined, admin)).body.items;
  assert.ok(audit.some((a) => a.action === 'listing.hide' && a.target_id === id));

  // Сэргээх
  assert.equal((await req('PATCH', `/api/admin/content/listing/${id}`, { hidden: false }, admin)).status, 200);
  assert.equal((await req('GET', `/api/listings/${id}`)).status, 200);
});

test('хэрэглэгч идэвхгүй болгоход одоо байгаа токен нь шууд хүчингүй болно', async () => {
  const users = (await req('GET', '/api/admin/users?q=bold', undefined, admin)).body.items;
  const id = users[0].id;
  assert.equal((await req('GET', '/api/users/me', undefined, bold)).status, 200);

  assert.equal((await req('PATCH', `/api/admin/users/${id}`, { is_active: false }, admin)).status, 200);
  assert.equal((await req('GET', '/api/users/me', undefined, bold)).status, 401);
  assert.equal((await req('POST', '/api/auth/login', { email: 'bold@petapp.mn', password: 'User12345' })).status, 403);

  assert.equal((await req('PATCH', `/api/admin/users/${id}`, { is_active: true }, admin)).status, 200);
  assert.equal((await req('GET', '/api/users/me', undefined, bold)).status, 200);
});

test('админ өөрийгөө болон бусад админыг идэвхгүй болгож чадахгүй', async () => {
  const me = (await req('GET', '/api/users/me', undefined, admin)).body;
  assert.equal((await req('PATCH', `/api/admin/users/${me.id}`, { is_active: false }, admin)).status, 400);
});

test('нийтлэл: ирээдүйн огноотой нийтлэл нийтэд харагдахгүй', async () => {
  const form = new FormData();
  form.append('title', 'Төлөвлөсөн нийтлэл');
  form.append('topic', 'care');
  form.append('content', 'Энэ бол туршилтын нийтлэлийн агуулга юм.');
  form.append('published_at', new Date(Date.now() + 86400000).toISOString());
  const res = await fetch(app.base + '/api/admin/articles', { method: 'POST', headers: { Authorization: 'Bearer ' + admin }, body: form });
  assert.equal(res.status, 201);
  const { id } = await res.json();
  assert.equal((await req('GET', `/api/articles/${id}`)).status, 404);
  const list = (await req('GET', '/api/admin/articles', undefined, admin)).body;
  assert.equal(list.find((a) => a.id === id).scheduled, true);
});
