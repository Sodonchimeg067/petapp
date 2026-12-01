// =====================================================================
// Автомат тестийн туслах (node:test)
//   - Тусдаа өгөгдлийн сан (нэр нь "_test"-ээр төгссөн) — үндсэн өгөгдөлд хүрэхгүй
//   - Тест бүрийн файлын эхэнд санг seed өгөгдлөөр шинэчилнэ (db/init.js --force)
//   - Апп-ыг санамсаргүй сул порт дээр асаана
//   - Имэйл илгээхгүй: mailer.outbox-д хадгалагдана
// Ажиллуулах: npm test
// =====================================================================
const path = require('path');
const os = require('os');
const fs = require('fs');
const { execFileSync } = require('child_process');

// ----- Орчны хувьсагч: app-ыг require хийхээс ӨМНӨ тохируулна -----
const TEST_DB = process.env.TEST_DATABASE_URL || 'postgres://petapp:petapp@localhost:5433/petapp_test';
// Хамгаалалт: санамсаргүй үндсэн сантай ажиллахаас сэргийлнэ
if (!/_test(\?|$)/.test(TEST_DB)) {
  throw new Error(`TEST_DATABASE_URL-ийн сангийн нэр "_test"-ээр төгсөх ёстой: ${TEST_DB}`);
}
process.env.DATABASE_URL = TEST_DB;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-' + 'x'.repeat(40);
process.env.APP_URL = 'http://localhost:test';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'petapp-test-uploads-'));
process.env.PRIVATE_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'petapp-test-private-'));
process.env.REMINDER_DAYS_BEFORE = '3';

const BACKEND = path.join(__dirname, '..');

// Санг seed өгөгдлөөр шинэчлэх (тусдаа процесс — init.js pool-оо өөрөө хаадаг)
function resetDatabase() {
  execFileSync(process.execPath, [path.join(BACKEND, 'db', 'init.js'), '--force'], {
    env: process.env,
    stdio: 'pipe',
  });
}

// Апп-ыг асааж { base, close } буцаана
async function startApp() {
  const app = require('../src/app');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    async close() {
      await new Promise((r) => server.close(r));
      await require('../src/db').end();
    },
  };
}

// HTTP хүсэлт: { status, body }
async function request(base, method, url, body, token) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(base + url, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* JSON биш хариу */ }
  return { status: res.status, body: json };
}

// Нэвтэрч токен авах
async function login(base, email, password) {
  const r = await request(base, 'POST', '/api/auth/login', { email, password });
  if (r.status !== 200) throw new Error(`Нэвтэрч чадсангүй (${email}): ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.token;
}

module.exports = { resetDatabase, startApp, request, login };
