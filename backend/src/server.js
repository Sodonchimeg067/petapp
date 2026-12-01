// =====================================================================
// Сервер асаах цэг: npm start
// Апп-ын тодорхойлолт нь app.js-д бий. Энд зөвхөн тохиргоог шалгаж,
// портыг сонсож, цаана ажиллах ажлуудыг эхлүүлнэ.
// =====================================================================
require('dotenv').config({ quiet: true });

// ----- JWT_SECRET шалгалт (NFR-12) -----
// Энэ түлхүүрээр нэвтрэлтийн токенд гарын үсэг зурдаг. Хэн нэгэн мэдвэл
// дурын хэрэглэгч, тэр дундаа админ болж нэвтрэх токен хуурамчаар үүсгэж чадна.
const secret = process.env.JWT_SECRET || '';
if (!secret) {
  console.error('АЛДАА: .env-д JWT_SECRET тохируулаагүй байна. Сервер асахгүй.');
  process.exit(1);
}
if (secret === 'change-this-to-a-long-random-string' || secret.length < 32) {
  console.warn('АНХААР: JWT_SECRET нь жишээ утга эсвэл хэт богино (32-оос цөөн тэмдэгт) байна.');
  console.warn(`  Шинэ түлхүүр үүсгэх:  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`);
  console.warn('  Гарсан утгыг .env-ийн JWT_SECRET-д хуулна. (Солиход бүх хэрэглэгч дахин нэвтэрнэ.)');
}

const app = require('./app');

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Сервер ажиллаж байна: http://localhost:${PORT}`);
  // UC-05.4: Вакцин/туулгын сануулгыг тогтмол шалгаж илгээх ажлыг эхлүүлнэ
  require('./jobs/reminders').startReminderJob();
  // SMTP тохиргоо зөв эсэхийг шалгаж консолд мэдэгдэнэ
  require('./utils/mailer').verifyMailer();
});
