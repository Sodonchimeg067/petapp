// =====================================================================
// Тэжээвэр амьтны үйлчилгээний нэгдсэн веб программ — Express апп
// 1) /api/...  хаягаар REST API үйлчилнэ
// 2) frontend/ хавтас дахь HTML, CSS, JS файлуудыг хөтөч рүү илгээнэ
// Портыг энд сонсдоггүй (server.js сонсоно) — ингэснээр автомат тест
// апп-ыг өөрийн портоор асааж турших боломжтой.
// =====================================================================
require('dotenv').config({ quiet: true });
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const app = express();

// Аюулгүй байдлын HTTP толгойнууд. Leaflet-ийн газрын зургийн
// хавтан (tile) зургийг зөвшөөрөхийн тулд CSP-г тохируулсан.
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org', 'https://*.tile.openstreetmap.org'],
      },
    },
  })
);

// JSON хэлбэрийн хүсэлтийн биеийг уншина
app.use(express.json({ limit: '1mb' }));

// Нэвтрэх, бүртгүүлэх оролдлогыг хязгаарлана (15 минутад 50 удаа)
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 50 });

// ----- API маршрутууд -----
app.use('/api/auth', authLimiter, require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/listings', require('./routes/listings'));
app.use('/api/reports', require('./routes/reports'));
// 2-р шат — UC-05: амьтны профайл, вакцин/туулга, дижитал карт, сануулга
app.use('/api/pets', require('./routes/pets'));
app.use('/api/vaccine-rules', require('./routes/vaccineRules'));
app.use('/api/reminders', require('./routes/reminders'));
// 3-р шат — UC-02, UC-07: үйлчилгээний газар, үнэ харьцуулах, сэтгэгдэл
app.use('/api/providers', require('./routes/providers'));
// 4-р шат — UC-03: зөвлөгөө, нийтлэл
app.use('/api/articles', require('./routes/articles'));
// 5-р шат — UC-08: админ хэсэг (зөвхөн admin эрхтэй)
app.use('/api/admin', require('./routes/admin'));
// 🔔 Систем доторх мэдэгдэл: вакцины сануулга + зарын хариу
app.use('/api/notifications', require('./routes/notifications'));
// Байгууллагын хэсэг: өөрөө бүртгүүлэх, "энэ миний байгууллага", мэдээлэл/үнэ шинэчлэх
app.use('/api/org', require('./routes/org'));
// Мэргэжилтэн (малын эмч) болох хүсэлт — зөвлөгөө бичих эрх
app.use('/api/experts', require('./routes/experts'));

// Серверийн төлөв шалгах
// Серверийн төлөв шалгах: өгөгдлийн сантай холбогдож байгаа эсэхийг ч харуулна
app.get('/api/health', async (req, res) => {
  try {
    await require('./db').query('SELECT 1');
    res.json({ status: 'ok', db: 'ok' });
  } catch (err) {
    res.status(503).json({ status: 'error', db: 'down' });
  }
});

// Олдоогүй API хаяг
app.use('/api', (req, res) => res.status(404).json({ error: 'Хаяг олдсонгүй.' }));

// ----- Хэрэглэгчийн оруулсан зургууд -----
app.use('/uploads', express.static(require('./utils/upload').UPLOAD_DIR));

// ----- Зарын хуваалцах хуудас: Open Graph мета таг (UC-06.6) -----
// Facebook-д холбоос хуваалцахад зураг, гарчиг харагдахын тулд
// сервер дээр мета тагийг HTML-д оруулж илгээнэ.
app.get('/listing/:id', require('./routes/sharePage'));

// ----- Frontend (статик файл) -----
app.use(express.static(path.join(__dirname, '..', '..', 'frontend')));

// ----- Өгөгдлийн сангийн холболтын алдаа -----
// ECONNREFUSED — сан унтарсан/порт буруу, ENOTFOUND — хост буруу,
// 57P03 — сан асаж байна, 28P01/28000 — нэвтрэх нэр, нууц үг буруу
const DB_CONN_CODES = ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', '57P03', '28P01', '28000', '3D000'];
function isDbConnectionError(err) {
  return DB_CONN_CODES.includes(err.code) ||
    (Array.isArray(err.errors) && err.errors.some((e) => DB_CONN_CODES.includes(e.code)));
}
// Терминалд 30 секундэд нэг л удаа анхааруулна (хүсэлт бүрт давтахгүй)
let lastDbWarning = 0;
function logDbDown(err) {
  if (Date.now() - lastDbWarning < 30000) return;
  lastDbWarning = Date.now();
  const code = err.code || (err.errors && err.errors[0] && err.errors[0].code);
  console.error(`⚠ Өгөгдлийн сантай холбогдож чадсангүй (${code}).`);
  console.error(code === '28P01' || code === '28000'
    ? '  .env-ийн DATABASE_URL дахь хэрэглэгчийн нэр, нууц үгийг шалгана уу.'
    : '  Docker асаалттай эсэхийг шалгаад төслийн хавтсанд:  docker compose up -d');
}

// ----- Алдаа барих (NFR-07: ойлгомжтой алдааны мэдэгдэл) -----
app.use((err, req, res, next) => {
  // Зургийн алдаа (multer)
  // Хүсэлтийн бие буруу JSON (жишээ нь хаалт дутуу) — клиентийн алдаа
  // Өгөгдлийн сантай холбогдож чадаагүй (унтарсан, порт буруу, нууц үг буруу г.м.).
  // Хэрэглэгчид ойлгомжтой мэдэгдэл, терминалд шалтгаан ба засах аргыг богино бичнэ
  // (урт stack trace хуудас бүрт давтагдахгүй).
  if (isDbConnectionError(err)) {
    logDbDown(err);
    return res.status(503).json({ error: 'Өгөгдлийн сантай холбогдож чадсангүй. Түр хүлээгээд дахин оролдоно уу.' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Хүсэлтийн өгөгдөл буруу хэлбэртэй байна.' });
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Зургийн хэмжээ 5 MB-аас ихгүй байна.' });
  }
  if (err.message === 'INVALID_IMAGE') {
    return res.status(400).json({ error: 'Зөвхөн JPG, PNG, WebP зураг оруулна уу.' });
  }
  // PostgreSQL-ийн CHECK хязгаарлалт зөрчигдсөн (жишээ нь ирээдүйн огноо).
  // Сервер ба өгөгдлийн сангийн цагийн бүс зөрүүтэй үед гарч болно.
  if (err.code === '23514') {
    return res.status(400).json({ error: 'Оруулсан утга зөвшөөрөгдөх хязгаараас гадуур байна (огноо ирээдүйд байж болохгүй).' });
  }
  console.error(err);
  res.status(500).json({ error: 'Серверт алдаа гарлаа. Түр хүлээгээд дахин оролдоно уу.' });
});

module.exports = app;
