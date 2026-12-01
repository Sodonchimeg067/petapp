// Байгууллагын бүртгэл: өөрөө бүртгүүлэх → админ баталгаажуулах, "Энэ миний байгууллага"
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { resetDatabase, startApp, request, login } = require('./helpers');

let app;
let admin;
let user;
const req = (...args) => request(app.base, ...args);

// Байгууллагын бүртгэл үүсгэж токен буцаана
async function registerOrg(email) {
  const r = await req('POST', '/api/auth/register', {
    name: 'Сарвуу эмнэлэг ХХК', email, phone: '99887766', contact_name: 'Б. Сараа', org_category: 'clinic',
    password: 'Org12345', consent: true, account_type: 'org',
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.role, 'org');
  return r.body.token;
}

// Байгууллагын маягт (multipart)
function providerForm(fields) {
  const fd = new FormData();
  const base = {
    name: 'Шинэ Сарвуу эмнэлэг', category: 'clinic', address: 'БЗД, 3-р хороо', phone: '99887766',
    work_hours: 'Да-Ба 09:00-18:00', lat: '47.92', lng: '106.95', registration_no: '6543210', license_no: 'МЭ-2026/015',
  };
  for (const [k, v] of Object.entries({ ...base, ...fields })) fd.append(k, v);
  return fd;
}
async function sendForm(method, url, fd, token) {
  const res = await fetch(app.base + url, { method, headers: { Authorization: 'Bearer ' + token }, body: fd });
  return { status: res.status, body: await res.json() };
}

before(async () => {
  resetDatabase();
  app = await startApp();
  admin = await login(app.base, 'admin@petapp.mn', 'Admin12345');
  user = await login(app.base, 'user@petapp.mn', 'User12345');
});
after(() => app.close());

test('бүртгэл: account_type-аар admin эрх авч болохгүй', async () => {
  const r = await req('POST', '/api/auth/register', { name: 'Хакер', email: 'h@test.mn', password: 'Nuuts123', consent: true, account_type: 'admin' });
  assert.equal(r.body.user.role, 'user');
});

test('байгууллагын бүртгэл: хариуцах хүн, утас заавал; хадгалагдана', async () => {
  const base = { name: 'Тест ХХК', email: 'x1@test.mn', password: 'Org12345', consent: true, account_type: 'org', org_category: 'grooming' };
  const noCategory = await req('POST', '/api/auth/register', { ...base, org_category: undefined, phone: '99001122', contact_name: 'Бат' });
  assert.equal(noCategory.status, 400);
  assert.equal(noCategory.body.field, 'org_category');
  const noContact = await req('POST', '/api/auth/register', { ...base, phone: '99001122' });
  assert.equal(noContact.status, 400);
  assert.equal(noContact.body.field, 'contact_name');
  const noPhone = await req('POST', '/api/auth/register', { ...base, contact_name: 'Бат' });
  assert.equal(noPhone.status, 400);
  assert.equal(noPhone.body.field, 'phone');

  const ok = await req('POST', '/api/auth/register', { ...base, phone: '99001122', contact_name: 'Бат' });
  assert.equal(ok.status, 201);
  const me = (await req('GET', '/api/users/me', undefined, ok.body.token)).body;
  assert.equal(me.name, 'Тест ХХК');
  assert.equal(me.contact_name, 'Бат');
  assert.equal(me.org_category, 'grooming');
  // Хувь хүнд хариуцах хүн хадгалагдахгүй
  const person = await req('POST', '/api/auth/register', { name: 'Хүн', email: 'x2@test.mn', password: 'Nuuts123', consent: true, contact_name: 'X' });
  assert.equal(person.body.user.contact_name, null);
});

test('байгууллагын хэсэг: энгийн хэрэглэгч 403', async () => {
  assert.equal((await req('GET', '/api/org/me', undefined, user)).status, 403);
});

test('шинэ байгууллага: хүлээгдэж буй үед нийтэд харагдахгүй, баталгаажсаны дараа "Баталгаажсан"', async () => {
  const org = await registerOrg('clinic1@test.mn');

  // Улсын бүртгэлийн дугааргүй бол татгалзана
  assert.equal((await sendForm('POST', '/api/org/provider', providerForm({ registration_no: '' }), org)).status, 400);

  const created = await sendForm('POST', '/api/org/provider', providerForm({}), org);
  assert.equal(created.status, 201);
  const id = created.body.id;

  // Хоёр дахь газар бүртгэх боломжгүй
  assert.equal((await sendForm('POST', '/api/org/provider', providerForm({ name: 'Өөр' }), org)).status, 409);

  // Нийтэд харагдахгүй
  assert.equal((await req('GET', `/api/providers/${id}`)).status, 404);
  assert.ok(!(await req('GET', '/api/providers')).body.some((p) => p.id === id));
  // Хүлээгдэж буй газарт сэтгэгдэл бичих боломжгүй
  assert.equal((await req('POST', `/api/providers/${id}/reviews`, { rating: 5, comment: 'Сайн' }, user)).status, 404);

  // Админ хүсэлтийг харна
  const pending = (await req('GET', '/api/admin/org-requests', undefined, admin)).body;
  assert.ok(pending.providers.some((p) => p.id === id && p.registration_no === '6543210'));
  // Татгалзахад шалтгаан заавал
  assert.equal((await req('PATCH', `/api/admin/providers/${id}/review`, { action: 'reject' }, admin)).status, 400);
  assert.equal((await req('PATCH', `/api/admin/providers/${id}/review`, { action: 'approve' }, admin)).status, 200);

  const pub = await req('GET', `/api/providers/${id}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.verified, true);
  assert.equal(pub.body.claimable, false);

  // Үнэ нэмэх → үнэ харьцуулахад гарна, эх сурвалж автоматаар "Байгууллагаас"
  assert.equal((await req('POST', '/api/org/prices', { service_name: 'Галзуугийн вакцин', price: 19000 }, org)).status, 201);
  const prices = (await req('GET', '/api/providers/prices?q=' + encodeURIComponent('Галзуу'))).body;
  const mine = prices.find((p) => p.provider_id === id);
  assert.equal(mine.price, 19000);
  assert.equal(mine.source, 'Байгууллагаас');

  // Өөрийгөө үнэлэх боломжгүй
  assert.equal((await req('POST', `/api/providers/${id}/reviews`, { rating: 5, comment: 'Бид шилдэг' }, org)).status, 403);

  // Самбар: үзсэн тоо
  const me = (await req('GET', '/api/org/me', undefined, org)).body;
  assert.equal(me.provider.status, 'approved');
  assert.ok(me.stats.view_count >= 1);
});

test('тусгай зөвшөөрөл: мал эмнэлэгт заавал, салонд заавал биш', async () => {
  const org = await registerOrg('license@test.mn');
  const clinic = await sendForm('POST', '/api/org/provider', providerForm({ license_no: '' }), org);
  assert.equal(clinic.status, 400);
  assert.match(clinic.body.error, /тусгай зөвшөөрл/);
  const salon = await sendForm('POST', '/api/org/provider', providerForm({ category: 'grooming', license_no: '' }), org);
  assert.equal(salon.status, 201);
});

test('татгалзсан бүртгэлийг засвал дахин шалгуулахаар очно', async () => {
  const org = await registerOrg('clinic2@test.mn');
  const { body } = await sendForm('POST', '/api/org/provider', providerForm({ name: 'Хуурамч эмнэлэг' }), org);
  await req('PATCH', `/api/admin/providers/${body.id}/review`, { action: 'reject', reason: 'Бүртгэлийн дугаар таарахгүй байна' }, admin);

  let me = (await req('GET', '/api/org/me', undefined, org)).body;
  assert.equal(me.provider.status, 'rejected');
  assert.equal(me.provider.review_note, 'Бүртгэлийн дугаар таарахгүй байна');

  const upd = await sendForm('PUT', '/api/org/provider', providerForm({ name: 'Засварласан эмнэлэг', registration_no: '7654321' }), org);
  assert.equal(upd.status, 200);
  me = (await req('GET', '/api/org/me', undefined, org)).body;
  assert.equal(me.provider.status, 'pending');
});

test('"Энэ миний байгууллага": админы оруулсан газрыг эзэмшиж, мэдээллээ шинэчилнэ', async () => {
  const org = await registerOrg('owner3@test.mn');
  const target = (await req('GET', '/api/providers?q=' + encodeURIComponent('Хотхон'))).body[0];
  assert.equal(target.claimable, true);

  assert.equal((await req('POST', '/api/org/claims', { provider_id: target.id, registration_no: '12' }, org)).status, 400);
  // Мал эмнэлэг тул тусгай зөвшөөрөлгүй бол татгалзана
  assert.equal((await req('POST', '/api/org/claims', { provider_id: target.id, registration_no: '5551234' }, org)).status, 400);
  assert.equal((await req('POST', '/api/org/claims', { provider_id: target.id, registration_no: '5551234', license_no: 'МЭ-1', note: 'Би захирал нь' }, org)).status, 201);
  // Давхар хүсэлт
  assert.equal((await req('POST', '/api/org/claims', { provider_id: target.id, registration_no: '5551234', license_no: 'МЭ-1' }, org)).status, 409);

  // Баталгаажихаас өмнө засах боломжгүй
  assert.equal((await sendForm('PUT', '/api/org/provider', providerForm({}), org)).status, 404);

  const claims = (await req('GET', '/api/admin/org-requests', undefined, admin)).body.claims;
  const claim = claims.find((c) => c.provider_id === target.id);
  assert.equal((await req('PATCH', `/api/admin/claims/${claim.id}`, { action: 'approve' }, admin)).status, 200);

  const pub = (await req('GET', `/api/providers/${target.id}`)).body;
  assert.equal(pub.verified, true);
  assert.equal(pub.claimable, false);

  // Одоо өөрөө засна
  const me = (await req('GET', '/api/org/me', undefined, org)).body;
  const upd = await sendForm('PUT', '/api/org/provider', providerForm({
    name: me.provider.name, lat: String(me.provider.lat), lng: String(me.provider.lng), work_hours: 'Өдөр бүр 24 цаг',
  }), org);
  assert.equal(upd.status, 200);
  assert.equal((await req('GET', `/api/providers/${target.id}`)).body.work_hours, 'Өдөр бүр 24 цаг');
  // Баталгаажсаны дараа улсын бүртгэлийн дугаарыг солих боломжгүй
  assert.equal((await req('GET', '/api/org/me', undefined, org)).body.provider.registration_no, '5551234');

  const audit = (await req('GET', '/api/admin/audit', undefined, admin)).body.items;
  assert.ok(audit.some((a) => a.action === 'claim.approve'));
});

test('бусдын үнийг өөрчлөх боломжгүй', async () => {
  const org = await registerOrg('clinic4@test.mn');
  // seed-ийн 1-р үнэ нь өөр газрынх
  assert.equal((await req('PUT', '/api/org/prices/1', { service_name: 'X', price: 1 }, org)).status, 404);
  assert.equal((await req('DELETE', '/api/org/prices/1', undefined, org)).status, 404);
});

test('давхардал: бүртгэлийн нэр/утас эзэнгүй газартай таарвал санал болгоно', async () => {
  // Seed-д "Цэвэрхэн Сарвуу гоо сайхан" салон (утас 70110005) эзэнгүй байгаа
  // ("Хотхон"-ыг өмнөх тест эзэмшүүлсэн тул ашиглахгүй)
  const byName = await req('POST', '/api/auth/register', {
    name: 'Цэвэрхэн салон ХХК', email: 'match1@test.mn', phone: '99112200', contact_name: 'Бат',
    org_category: 'clinic', password: 'Org12345', consent: true, account_type: 'org',
  });
  const m1 = (await req('GET', '/api/org/match', undefined, byName.body.token)).body;
  assert.ok(m1.some((p) => p.name.startsWith('Цэвэрхэн')), 'нэрийн онцлог үгээр олдох ёстой');
  assert.ok(!m1.some((p) => p.name.startsWith('Хотхон')), 'эзэнтэй болсон газар санал болгогдохгүй');

  const byPhone = await req('POST', '/api/auth/register', {
    name: 'Огт өөр нэр', email: 'match2@test.mn', phone: '7011-0005', contact_name: 'Бат',
    org_category: 'clinic', password: 'Org12345', consent: true, account_type: 'org',
  });
  const m2 = (await req('GET', '/api/org/match', undefined, byPhone.body.token)).body;
  assert.equal(m2[0].phone_match, true, 'утсаар олдох ёстой');

  // "Мал эмнэлэг" гэх мэт ерөнхий үгээр л таарвал санал болгохгүй
  const generic = await req('POST', '/api/auth/register', {
    name: 'Мал эмнэлэг ХХК', email: 'match3@test.mn', phone: '99001100', contact_name: 'Бат',
    org_category: 'clinic', password: 'Org12345', consent: true, account_type: 'org',
  });
  assert.deepEqual((await req('GET', '/api/org/match', undefined, generic.body.token)).body, []);
});

test('шинэ газар: тохиргооны үнүүд хамт хадгалагдана, буруу бол юу ч хадгалахгүй', async () => {
  const org = await registerOrg('prices@test.mn');
  const bad = await sendForm('POST', '/api/org/provider', providerForm({ prices: JSON.stringify([{ service_name: 'Үзлэг', price: -1 }]) }), org);
  assert.equal(bad.status, 400);
  assert.equal((await req('GET', '/api/org/me', undefined, org)).body.provider, null, 'алдаатай бол газар үүсэхгүй');

  const ok = await sendForm('POST', '/api/org/provider', providerForm({
    prices: JSON.stringify([{ service_name: 'Үзлэг', price: 15000 }, { service_name: 'Галзуугийн вакцин', price: 20000 }]),
  }), org);
  assert.equal(ok.status, 201);
  const me = (await req('GET', '/api/org/me', undefined, org)).body;
  assert.equal(me.prices.length, 2);
  assert.ok(me.prices.every((p) => p.source === 'Байгууллагаас'));
});
