// UC-05 амьтан/вакцин/сануулга, UC-06 зар/мэдээлэх, 🔔 мэдэгдэл, UC-07 сэтгэгдэл
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { resetDatabase, startApp, request, login } = require('./helpers');

let app;
let user; // user@petapp.mn
let bold; // bold@petapp.mn
const req = (...args) => request(app.base, ...args);

// "YYYY-MM-DD"-д хоног нэмэх (UTC-ээр — цагийн бүсээс болж өдөр зөрөхгүй)
function addDays(date, days) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

before(async () => {
  resetDatabase();
  app = await startApp();
  user = await login(app.base, 'user@petapp.mn', 'User12345');
  bold = await login(app.base, 'bold@petapp.mn', 'User12345');
});
after(() => app.close());

// ----- UC-05 -----

test('амьтан: нэвтрээгүй бол 401', async () => {
  assert.equal((await req('GET', '/api/pets')).status, 401);
});

test('вакцин: дүрмээр бүртгэвэл дараагийн хугацаа = огноо + давтамж', async () => {
  const pets = (await req('GET', '/api/pets', undefined, user)).body;
  const rules = (await req('GET', '/api/vaccine-rules')).body;
  const rabies = rules.find((r) => r.name === 'Галзуугийн вакцин');
  const date = '2026-01-15';
  const r = await req('POST', `/api/pets/${pets[0].id}/records`, { rule_id: rabies.id, date }, user);
  assert.equal(r.status, 201);
  assert.equal(r.body.next_due_date, addDays(date, rabies.interval_days));
});

test('вакцин: ирээдүйн огноо 400, дараагийн хугацаа өмнө байвал 400', async () => {
  const pets = (await req('GET', '/api/pets', undefined, user)).body;
  const url = `/api/pets/${pets[0].id}/records`;
  assert.equal((await req('POST', url, { rule_id: 1, date: '2999-01-01' }, user)).status, 400);
  assert.equal((await req('POST', url, { type: 'vaccine', name: 'X', date: '2026-01-10', next_due_date: '2026-01-01' }, user)).status, 400);
});

test('амьтан: бусдын амьтныг харах, засах боломжгүй (403)', async () => {
  const pets = (await req('GET', '/api/pets', undefined, user)).body;
  assert.equal((await req('GET', `/api/pets/${pets[0].id}`, undefined, bold)).status, 403);
  assert.equal((await req('POST', `/api/pets/${pets[0].id}/records`, { rule_id: 1, date: '2026-01-01' }, bold)).status, 403);
});

test('дижитал карт: нэвтрээгүй хүнд утас харагдахгүй, нэвтэрсэн хүнд харагдана', async () => {
  const pets = (await req('GET', '/api/pets', undefined, user)).body;
  const pet = (await req('GET', `/api/pets/${pets[0].id}`, undefined, user)).body;
  const anon = await req('GET', `/api/pets/card/${pet.card_token}`);
  assert.equal(anon.status, 200);
  assert.equal(anon.body.owner_phone, null);
  const logged = await req('GET', `/api/pets/card/${pet.card_token}`, undefined, bold);
  assert.ok(logged.body.owner_phone);
  // Холбоос шинэчлэхэд хуучин нь хүчингүй
  await req('POST', `/api/pets/${pet.id}/card-token`, undefined, user);
  assert.equal((await req('GET', `/api/pets/card/${pet.card_token}`)).status, 404);
});

test('сануулга: хугацаа ойртсон бүртгэлд үүснэ, давтан ажиллуулахад давхардахгүй', async () => {
  const { runReminderCheck } = require('../src/jobs/reminders');
  const { outbox } = require('../src/utils/mailer');
  outbox.length = 0;
  const first = await runReminderCheck();
  assert.ok(first > 0, 'сануулга үүсэх ёстой');
  assert.ok(outbox.some((m) => m.to === 'user@petapp.mn'), 'имэйл илгээгдэх ёстой');
  assert.equal(await runReminderCheck(), 0, 'хоёр дахь удаа шинэ сануулга үүсэхгүй');
});

// ----- 🔔 мэдэгдэл -----

test('мэдэгдэл: зарын хариу хонх дээр ирж, эзэн үзэхэд уншсан болно', async () => {
  const before = (await req('GET', '/api/notifications/unread-count', undefined, user)).body.count;
  const items = (await req('GET', '/api/notifications', undefined, user)).body;
  const reply = items.find((n) => n.kind === 'reply' && !n.read_at);
  assert.ok(reply, 'seed-д уншаагүй хариу байх ёстой');

  const listingId = reply.link.split('/').pop();
  const replies = await req('GET', `/api/listings/${listingId}/replies`, undefined, user);
  assert.equal(replies.body.is_owner, true);

  const afterCount = (await req('GET', '/api/notifications/unread-count', undefined, user)).body.count;
  assert.ok(afterCount < before);
});

test('мэдэгдэл: зарт хариу бичихэд эзэнд имэйл очно', async () => {
  const { outbox } = require('../src/utils/mailer');
  outbox.length = 0;
  const mine = (await req('GET', '/api/listings/mine', undefined, user)).body;
  const r = await req('POST', `/api/listings/${mine[0].id}/replies`, { message: 'Энэ амьтныг харсан.' }, bold);
  assert.equal(r.status, 201);
  await new Promise((resolve) => setTimeout(resolve, 50)); // имэйл асинхроноор явна
  assert.ok(outbox.some((m) => m.to === 'user@petapp.mn' && m.subject.includes('хариу')));
});

// ----- Мэдээлэх (reports) -----

test('мэдээлэх: target_id тоо биш бол 400 (500 биш)', async () => {
  const r = await req('POST', '/api/reports', { target_type: 'listing', target_id: 'abc', reason: 'спам' }, bold);
  assert.equal(r.status, 400);
});

test('мэдээлэх: өөрийн зарыг мэдээлэхгүй, бусдынхыг нэг л удаа', async () => {
  const mine = (await req('GET', '/api/listings/mine', undefined, user)).body;
  const id = mine[0].id;
  assert.equal((await req('POST', '/api/reports', { target_type: 'listing', target_id: id, reason: 'x' }, user)).status, 400);
  assert.equal((await req('POST', '/api/reports', { target_type: 'listing', target_id: id, reason: 'Хуурамч' }, bold)).status, 201);
  assert.equal((await req('POST', '/api/reports', { target_type: 'listing', target_id: id, reason: 'Дахин' }, bold)).status, 409);
});

// ----- UC-07 сэтгэгдэл -----

test('сэтгэгдэл: нэг газарт нэг л удаа, 1-5 од', async () => {
  assert.equal((await req('POST', '/api/providers/2/reviews', { rating: 6, comment: 'Сайн байна' }, user)).status, 400);
  // user@petapp.mn seed-д 2-р газарт сэтгэгдэл бичсэн
  assert.equal((await req('POST', '/api/providers/2/reviews', { rating: 5, comment: 'Дахиад бичлээ' }, user)).status, 409);
  assert.equal((await req('PUT', '/api/providers/2/reviews/mine', { rating: 3, comment: 'Зассан сэтгэгдэл' }, user)).status, 200);
});

test('газар: байршлаас зай тооцож ойроос нь эрэмбэлнэ', async () => {
  const r = await req('GET', '/api/providers?lat=47.9195&lng=106.96');
  assert.equal(r.status, 200);
  const d = r.body.map((p) => p.distance_km);
  assert.deepEqual(d, [...d].sort((a, b) => a - b));
  assert.equal(d[0], 0);
});
