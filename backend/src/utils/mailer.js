// =====================================================================
// Имэйл илгээх хэрэгсэл (nodemailer + SMTP)
//
// .env-д SMTP_HOST тохируулсан бол жинхэнэ имэйл илгээнэ.
// Тохируулаагүй бол (хөгжүүлэлтийн үед) серверийн консол руу хэвлэнэ —
// ингэснээр SMTP-гүйгээр ч нууц үг сэргээх холбоосыг туршиж болно.
//
// Gmail-ээр илгээх жишээ (.env):
//   SMTP_HOST=smtp.gmail.com
//   SMTP_PORT=465
//   SMTP_USER=tanii.hayag@gmail.com
//   SMTP_PASS=xxxx xxxx xxxx xxxx   ← Google-ийн "App password" (энгийн нууц үг БИШ)
//   MAIL_FROM="PetApp <tanii.hayag@gmail.com>"
// =====================================================================
const nodemailer = require('nodemailer');

let transporter = null;
// NODE_ENV=test үед "илгээсэн" имэйлүүд (автомат тест шалгана)
const outbox = [];

// SMTP холболтыг анх хэрэгтэй үед нэг удаа үүсгэнэ
function getTransporter() {
  if (transporter || !process.env.SMTP_HOST) return transporter;
  const port = Number(process.env.SMTP_PORT) || 587;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465, // 465 — шууд TLS, 587 — STARTTLS (холбогдсоны дараа шифрлэнэ)
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transporter;
}

// HTML-д оруулахаас өмнө тусгай тэмдэгтийг аюулгүй болгох
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Энгийн текстийг (мөр шилжилттэй) HTML имэйл болгох.
// options.button = { text, url } өгвөл том товч нэмнэ.
// options.code = '123456' өгвөл баталгаажуулах кодыг том, тод харуулна.
function toHtml(text, options = {}) {
  const body = esc(text).replace(/\n/g, '<br>');
  const code = options.code
    ? `<p style="margin:24px 0;text-align:center">
         <span style="display:inline-block;font-size:32px;font-weight:bold;letter-spacing:8px;
                      background:#fff3ea;color:#c95f1a;padding:12px 24px;border-radius:10px;
                      font-family:'Courier New',monospace">${esc(options.code)}</span></p>`
    : '';
  const button = options.button
    ? `<p style="margin:24px 0"><a href="${esc(options.button.url)}"
         style="background:#e8772e;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;display:inline-block">
         ${esc(options.button.text)}</a></p>`
    : '';
  return `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#2b2b2b;line-height:1.5">
      <h2 style="color:#e8772e">🐾 PetApp</h2>
      <p>${body}</p>
      ${code}
      ${button}
      <hr style="border:none;border-top:1px solid #eee">
      <p style="color:#888;font-size:12px">Энэ имэйлийг PetApp систем автоматаар илгээсэн. Хариу бичих шаардлагагүй.</p>
    </div>`;
}

// Имэйл илгээх. Амжилтгүй бол алдаа шиднэ (дуудсан тал нь шийднэ).
//   to       — хүлээн авагч
//   subject  — гарчиг
//   text     — энгийн текст (HTML-гүй хөтөлбөрт харагдана)
//   options  — { button: { text, url }, code: '123456' }
async function sendEmail(to, subject, text, options = {}) {
  // Энгийн текст хувилбарт код, товчны холбоосыг төгсгөлд нь нэмнэ
  let plain = text;
  if (options.code) plain += `\n\nБаталгаажуулах код: ${options.code}`;
  if (options.button) plain += `\n\n${options.button.text}: ${options.button.url}`;

  // Автомат тестийн үед имэйл илгээхгүй, санах ойд хадгална (тест кодыг эндээс уншина)
  if (process.env.NODE_ENV === 'test') {
    outbox.push({ to, subject, text: plain, options });
    return;
  }

  const t = getTransporter();
  if (!t) {
    // SMTP тохируулаагүй — консол руу
    console.log('\n========== ИМЭЙЛ (SMTP тохируулаагүй тул консолд) ==========');
    console.log('Хэнд:  ', to);
    console.log('Гарчиг:', subject);
    console.log(plain);
    console.log('============================================================\n');
    return;
  }
  await t.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject,
    text: plain,
    html: toHtml(text, options),
  });
}

// Сервер асахад SMTP тохиргоо зөв эсэхийг шалгах (нууц үг буруу гэх мэтийг эрт мэдэх)
async function verifyMailer() {
  const t = getTransporter();
  if (!t) {
    console.log('Имэйл: SMTP тохируулаагүй — имэйлүүд консол руу хэвлэгдэнэ.');
    return;
  }
  try {
    await t.verify();
    console.log(`Имэйл: SMTP холболт амжилттай (${process.env.SMTP_HOST}).`);
  } catch (err) {
    console.error(`Имэйл: SMTP-д холбогдож чадсангүй (${process.env.SMTP_HOST}): ${err.message}`);
  }
}

module.exports = { sendEmail, verifyMailer, outbox };
