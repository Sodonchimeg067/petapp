// Мэргэжилтэн (малын эмч): "Мэргэжилтэн болох" хүсэлт → админ баталгаажуулалт →
// нийтлэл бичих эрх (сервер талын 403), эхний нийтлэлийн шалгалт, сэтгэгдэл, эмнэлгийн баталгаа
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { resetDatabase, startApp, request, login } = require('./helpers');

let app;
let admin;
let user;
let doc; // үнэмлэхний жишээ зураг (PNG)
const req = (...args) => request(app.base, ...args);

async function sendForm(method, url, fields, token, file) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append(file.field, new Blob([file.buffer], { type: 'image/png' }), 'doc.png');
  const res = await fetch(app.base + url, { method, headers: { Authorization: 'Bearer ' + token }, body: fd });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
}

const ARTICLE = {
  title: 'Нохойн шүдийг хэрхэн арчлах вэ',
  topic: 'care',
  content: 'Шүдний өвчин нь нохойнд хамгийн түгээмэл тохиолддог асуудлын нэг. '.repeat(4) + '\n\n## Зөвлөгөө\n- Долоо хоногт 2-3 удаа угаана',
};

before(async () => {
  resetDatabase();
  app = await startApp();
  admin = await login(app.base, 'admin@petapp.mn', 'Admin12345');
  user = await login(app.base, 'user@petapp.mn', 'User12345');
  doc = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#ccc' } }).png().toBuffer();
});
after(() => app.close());

test('эрх: энгийн хэрэглэгч нийтлэл нийтлэх API-д 403 (товч нуухаас гадна сервер шалгана)', async () => {
  assert.equal((await sendForm('POST', '/api/articles', ARTICLE, user)).status, 403);
  assert.equal((await req('GET', '/api/articles/mine', undefined, user)).status, 403);
  assert.equal((await sendForm('POST', '/api/articles', ARTICLE, '')).status, 401);
});

test('хүсэлт: бичиг баримтгүй бол 400; баримт нийтэд нээлттэй биш, зөвхөн админ харна', async () => {
  const r = await req('POST', '/api/auth/register', { name: 'Ганаа', email: 'ganaa@test.mn', password: 'Nuuts123', consent: true });
  const ganaa = r.body.token;

  const noDoc = await sendForm('POST', '/api/experts/request', { license_no: 'МЭҮ-1', clinic_name: 'Сарвуу' }, ganaa);
  assert.equal(noDoc.status, 400);
  assert.equal(noDoc.body.field, 'document');

  const ok = await sendForm('POST', '/api/experts/request', { license_no: 'МЭҮ-2020/11', clinic_name: 'Сарвуу мал эмнэлэг', provider_id: '1' }, ganaa, { field: 'document', buffer: doc });
  assert.equal(ok.status, 201);
  // Давхар хүсэлт
  assert.equal((await sendForm('POST', '/api/experts/request', { license_no: 'X-1', clinic_name: 'Өөр эмнэлэг' }, ganaa, { field: 'document', buffer: doc })).status, 409);

  const pending = (await req('GET', '/api/admin/expert-requests', undefined, admin)).body;
  const mine = pending.find((x) => x.user_email === 'ganaa@test.mn');
  assert.equal(mine.provider_name, 'Сарвуу мал эмнэлэг');

  // Бичиг баримт: хэрэглэгч 403, админ 200 (зураг), /uploads-аар нээгдэхгүй
  assert.equal((await req('GET', `/api/admin/expert-requests/${mine.id}/document`, undefined, ganaa)).status, 403);
  const file = await fetch(`${app.base}/api/admin/expert-requests/${mine.id}/document`, { headers: { Authorization: 'Bearer ' + admin } });
  assert.equal(file.status, 200);
  assert.match(file.headers.get('content-type'), /image/);
  assert.equal(file.headers.get('cache-control'), 'no-store');
});

test('баталгаажуулалт → expert эрх → эхний 2 нийтлэл шалгалттай, дараагийнх шууд нийтлэгдэнэ', async () => {
  const ganaa = await login(app.base, 'ganaa@test.mn', 'Nuuts123');
  const id = (await req('GET', '/api/admin/expert-requests', undefined, admin)).body.find((x) => x.user_email === 'ganaa@test.mn').id;
  assert.equal((await req('PATCH', `/api/admin/expert-requests/${id}`, { action: 'approve' }, admin)).status, 200);

  // Токен шинэчлэхгүйгээр эрх шууд хүчинтэй (requireAuth эрхийг өгөгдлийн сангаас уншдаг)
  const me = (await req('GET', '/api/users/me', undefined, ganaa)).body;
  assert.equal(me.role, 'expert');
  assert.equal(me.expert_verified, true);

  // Хэт богино агуулга
  assert.equal((await sendForm('POST', '/api/articles', { ...ARTICLE, content: 'богино' }, ganaa)).status, 400);

  const a1 = await sendForm('POST', '/api/articles', ARTICLE, ganaa);
  assert.equal(a1.status, 201);
  assert.equal(a1.body.status, 'pending');
  assert.equal((await req('GET', `/api/articles/${a1.body.id}`)).status, 404, 'шалгалт хүлээж буй нь нийтэд харагдахгүй');

  // Админ нийтэлнэ → зохиогч, "Баталгаажсан малын эмч", эмнэлэг харагдана
  assert.equal((await req('PATCH', `/api/admin/articles/${a1.body.id}/review`, { action: 'approve' }, admin)).status, 200);
  const pub = (await req('GET', `/api/articles/${a1.body.id}`)).body;
  assert.equal(pub.author.name, 'Ганаа');
  assert.equal(pub.author.expert, true);
  assert.equal(pub.author.clinic, 'Сарвуу мал эмнэлэг');

  // 2 дахь нийтлэл мөн шалгалттай; татгалзвал шалтгаантай
  const a2 = await sendForm('POST', '/api/articles', { ...ARTICLE, title: 'Хоёр дахь' }, ganaa);
  assert.equal(a2.body.status, 'pending');
  assert.equal((await req('PATCH', `/api/admin/articles/${a2.body.id}/review`, { action: 'reject' }, admin)).status, 400);
  await req('PATCH', `/api/admin/articles/${a2.body.id}/review`, { action: 'approve' }, admin);

  // 2 нийтлэл нийтлэгдсэн → 3 дахь нь шууд
  const a3 = await sendForm('POST', '/api/articles', { ...ARTICLE, title: 'Гурав дахь' }, ganaa);
  assert.equal(a3.body.status, 'published');
  assert.equal((await req('GET', `/api/articles/${a3.body.id}`)).status, 200);

  // Бусдын нийтлэлийг засах, устгах боломжгүй
  const expert2 = await login(app.base, 'expert@petapp.mn', 'User12345');
  assert.equal((await sendForm('PUT', `/api/articles/${a3.body.id}`, ARTICLE, expert2)).status, 404);
  assert.equal((await req('DELETE', `/api/articles/${a3.body.id}`, undefined, expert2)).status, 404);
});

test('эрх цуцлах: дахин нийтлэх боломжгүй, "Баталгаажсан" тэмдэг алга болно', async () => {
  const ganaa = await login(app.base, 'ganaa@test.mn', 'Nuuts123');
  const experts = (await req('GET', '/api/admin/experts', undefined, admin)).body;
  const g = experts.find((x) => x.email === 'ganaa@test.mn');
  assert.equal(g.article_count, 3);
  assert.equal((await req('POST', `/api/admin/experts/${g.id}/revoke`, { reason: 'Үнэмлэхийн хугацаа дууссан' }, admin)).status, 200);
  assert.equal((await sendForm('POST', '/api/articles', ARTICLE, ganaa)).status, 403);
  const list = (await req('GET', '/api/articles?q=' + encodeURIComponent('Гурав дахь'))).body.items;
  assert.equal(list[0].author.expert, false);
});

test('сэтгэгдэл: нэвтэрсэн хэрэглэгч бичнэ, зөвхөн өөрийнхөө (админ бүгдийг) устгана', async () => {
  const a = (await req('GET', '/api/articles?topic=vaccine')).body.items[0];
  assert.equal((await req('POST', `/api/articles/${a.id}/comments`, { body: 'Асуулт байна' })).status, 401);
  const c = await req('POST', `/api/articles/${a.id}/comments`, { body: 'Муурыг хэдэн сартайд вакцинжуулах вэ?' }, user);
  assert.equal(c.status, 201);
  const comments = (await req('GET', `/api/articles/${a.id}/comments`)).body;
  assert.ok(comments.some((x) => x.expert && x.is_author), 'seed-д зохиогч эмчийн хариу байх ёстой');

  const bold = await login(app.base, 'bold@petapp.mn', 'User12345');
  assert.equal((await req('DELETE', `/api/articles/${a.id}/comments/${c.body.id}`, undefined, bold)).status, 404);
  assert.equal((await req('DELETE', `/api/articles/${a.id}/comments/${c.body.id}`, undefined, user)).status, 200);
});

test('эмнэлэг ажилтнаа батална: зөвхөн баталгаажсан, тухайн эмнэлгийн эзэн', async () => {
  // Болдын seed хүсэлт: "Эрүүл Тэжээвэр клиник" (id=2) — эзэнгүй тул хэн ч батлах боломжгүй
  const orgReg = await req('POST', '/api/auth/register', {
    name: 'Эрүүл Тэжээвэр', email: 'eruul@test.mn', phone: '70110002', contact_name: 'Бат',
    org_category: 'clinic', password: 'Org12345', consent: true, account_type: 'org',
  });
  const org = orgReg.body.token;
  assert.deepEqual((await req('GET', '/api/org/expert-requests', undefined, org)).body, []);

  // Эмнэлгийг эзэмшиж баталгаажуулна
  await req('POST', '/api/org/claims', { provider_id: 2, registration_no: '5012345', license_no: 'МЭ-1' }, org);
  const claim = (await req('GET', '/api/admin/org-requests', undefined, admin)).body.claims.find((x) => x.provider_id === 2);
  await req('PATCH', `/api/admin/claims/${claim.id}`, { action: 'approve' }, admin);

  const list = (await req('GET', '/api/org/expert-requests', undefined, org)).body;
  assert.equal(list.length, 1);
  assert.equal((await req('POST', `/api/org/expert-requests/${list[0].id}/endorse`, undefined, org)).status, 200);
  const pending = (await req('GET', '/api/admin/expert-requests', undefined, admin)).body;
  assert.ok(pending.find((x) => x.id === list[0].id).endorsed_at, 'админд "эмнэлэг баталсан" харагдана');
});
