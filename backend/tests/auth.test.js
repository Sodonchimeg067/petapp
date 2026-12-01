// UC-04: Бүртгүүлэх, нэвтрэх, түгжих, нууц үг сэргээх (6 оронтой код)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { resetDatabase, startApp, request, login } = require('./helpers');

let app;
const req = (...args) => request(app.base, ...args);

before(async () => {
  resetDatabase();
  app = await startApp();
});
after(() => app.close());

test('бүртгүүлэх: сул нууц үг 400, алдаатай талбарыг заана', async () => {
  const r = await req('POST', '/api/auth/register', { name: 'Бат', email: 'bat@test.mn', password: 'abcdefgh', consent: true });
  assert.equal(r.status, 400);
  assert.equal(r.body.field, 'password');
});

test('бүртгүүлэх: зөвшөөрөлгүй бол 400', async () => {
  const r = await req('POST', '/api/auth/register', { name: 'Бат', email: 'bat@test.mn', password: 'Nuuts123', consent: false });
  assert.equal(r.status, 400);
  assert.equal(r.body.field, 'consent');
});

test('бүртгүүлэх: амжилттай бол токен буцаана, имэйлийг жижиг үсгээр хадгална', async () => {
  const r = await req('POST', '/api/auth/register', { name: 'Бат', email: '  Bat@Test.MN ', password: 'Nuuts123', consent: true });
  assert.equal(r.status, 201);
  assert.ok(r.body.token);
  assert.equal(r.body.user.email, 'bat@test.mn');
});

test('бүртгүүлэх: давхардсан имэйл 409 (том жижиг үсэг ялгахгүй)', async () => {
  const r = await req('POST', '/api/auth/register', { name: 'Бат 2', email: 'BAT@test.mn', password: 'Nuuts123', consent: true });
  assert.equal(r.status, 409);
});

test('бүртгүүлэх: зэрэг ирсэн ижил хүсэлтээс зөвхөн нэг нь амжилттай', async () => {
  const body = { name: 'Зэрэг', email: 'race@test.mn', password: 'Nuuts123', consent: true };
  const results = await Promise.all([1, 2, 3].map(() => req('POST', '/api/auth/register', body)));
  const codes = results.map((r) => r.status).sort();
  assert.deepEqual(codes, [201, 409, 409]);
});

test('нэвтрэх: буруу нууц үг 401, зөв бол 200', async () => {
  assert.equal((await req('POST', '/api/auth/login', { email: 'bat@test.mn', password: 'Buruu123' })).status, 401);
  assert.equal((await req('POST', '/api/auth/login', { email: 'bat@test.mn', password: 'Nuuts123' })).status, 200);
});

test('нэвтрэх: 5 удаа буруу оруулбал түгжинэ (423), зөв нууц үг ч ажиллахгүй', async () => {
  for (let i = 0; i < 5; i++) {
    await req('POST', '/api/auth/login', { email: 'race@test.mn', password: 'Buruu123' });
  }
  const r = await req('POST', '/api/auth/login', { email: 'race@test.mn', password: 'Nuuts123' });
  assert.equal(r.status, 423);
});

test('буруу JSON илгээвэл 500 биш 400', async () => {
  const r = await req('POST', '/api/auth/login', '{"email": ');
  assert.equal(r.status, 400);
});

test('нууц үг сэргээх: код → шалгах → шинэ нууц үг → нэвтрэх', async () => {
  const { outbox } = require('../src/utils/mailer');
  outbox.length = 0;

  // Бүртгэлгүй имэйлд ч ижил хариу (хэн бүртгэлтэйг задруулахгүй), имэйл явахгүй
  const unknown = await req('POST', '/api/auth/forgot-password', { email: 'nobody@test.mn' });
  assert.equal(unknown.status, 200);
  assert.equal(outbox.length, 0);

  const sent = await req('POST', '/api/auth/forgot-password', { email: 'bat@test.mn' });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.message, unknown.body.message);
  assert.equal(outbox.length, 1);
  const code = outbox[0].options.code;
  assert.match(code, /^\d{6}$/);

  // 1 минутын дотор дахин хүсэхэд шинэ имэйл явахгүй
  await req('POST', '/api/auth/forgot-password', { email: 'bat@test.mn' });
  assert.equal(outbox.length, 1);

  const wrong = code === '000000' ? '111111' : '000000';
  assert.equal((await req('POST', '/api/auth/verify-reset-code', { email: 'bat@test.mn', code: wrong })).status, 400);
  // Зайтай бичсэн ч хүлээн авна
  assert.equal((await req('POST', '/api/auth/verify-reset-code', { email: 'bat@test.mn', code: code.slice(0, 3) + ' ' + code.slice(3) })).status, 200);

  const reset = await req('POST', '/api/auth/reset-password', { email: 'bat@test.mn', code, password: 'Shine2026' });
  assert.equal(reset.status, 200);
  // Нэг удаа л ашиглагдана
  assert.equal((await req('POST', '/api/auth/reset-password', { email: 'bat@test.mn', code, password: 'Shine2027' })).status, 400);

  assert.equal((await req('POST', '/api/auth/login', { email: 'bat@test.mn', password: 'Nuuts123' })).status, 401);
  assert.ok(await login(app.base, 'bat@test.mn', 'Shine2026'));
});

test('нууц үг сэргээх: 5 удаа буруу оруулбал зөв код ч хүчингүй', async () => {
  const { outbox } = require('../src/utils/mailer');
  outbox.length = 0;
  await req('POST', '/api/auth/forgot-password', { email: 'user@petapp.mn' });
  const code = outbox[0].options.code;
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) {
    await req('POST', '/api/auth/verify-reset-code', { email: 'user@petapp.mn', code: wrong });
  }
  assert.equal((await req('POST', '/api/auth/verify-reset-code', { email: 'user@petapp.mn', code })).status, 400);
});
