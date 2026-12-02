// =====================================================================
// UC-05.4 Сануулга илгээх ажил (background job)
//
// Ажиллах зарчим:
//   1) Тогтмол хугацаанд (анхдагч нь 60 минут тутам) ажиллана.
//   2) Вакцин/туулгын ХАМГИЙН СҮҮЛИЙН бүртгэл (current_health_records) дундаас
//      дараагийн хугацаа нь REMINDER_DAYS_BEFORE хоногийн дотор болсон эсвэл
//      хэтэрсэн бүртгэлийг олно.
//   3) Тус бүрд хоёр сувгаар сануулга үүсгэнэ:
//        - system: сайт доторх мэдэгдэл (хонх 🔔) — шууд "sent" төлөвтэй
//        - email:  имэйл илгээнэ — "pending" → "sent" эсвэл "failed"
//   4) reminders хүснэгтийн UNIQUE (record_id, due_date, channel) хязгаарлалт
//      нь нэг хугацаанд нэг сувгаар ЗӨВХӨН НЭГ удаа сануулахыг баталгаажуулна.
//      Сервер олон удаа дахин асаасан ч давхар имэйл явахгүй.
// =====================================================================
const pool = require('../db');
const { sendEmail } = require('../utils/mailer');

// Хэдэн хоногийн өмнөөс сануулах, хэдэн минут тутам шалгах (.env-ээс өөрчилж болно)
const DAYS_BEFORE = Number(process.env.REMINDER_DAYS_BEFORE) || 3;
const CHECK_MINUTES = Number(process.env.REMINDER_CHECK_MINUTES) || 60;

// Төрлийн монгол нэр (имэйлийн текстэд)
const TYPE_LABEL = { vaccine: 'вакцин', deworming: 'туулга' };

// Имэйлийн текст бэлдэх
function emailText(row) {
  const when = row.days_left < 0
    ? `${-row.days_left} хоногоор хэтэрсэн байна`
    : row.days_left === 0 ? 'өнөөдөр' : `${row.days_left} хоногийн дараа`;
  return [
    `Сайн байна уу, ${row.user_name}!`,
    '',
    `Таны "${row.pet_name}"-ийн ${TYPE_LABEL[row.type]} — "${row.name}" хийлгэх хугацаа ${when} (${row.next_due_date}).`,
    `Өмнө нь хийлгэсэн огноо: ${row.date}`,
    '',
    `Дэлгэрэнгүй: ${process.env.APP_URL}/pet.html?id=${row.pet_id}`,
    '',
    'Хийлгэсний дараа шинэ бүртгэл нэмбэл дараагийн хугацааг автоматаар тооцно.',
    '— PetApp',
  ].join('\n');
}

// Нэг удаагийн шалгалт. Үүсгэсэн сануулгын тоог буцаана.
async function runReminderCheck() {
  // 1) Сануулах ёстой бүртгэлүүд
  const due = await pool.query(
    `SELECT c.id, c.pet_id, c.type, c.name, c.date, c.next_due_date,
            (c.next_due_date - CURRENT_DATE) AS days_left,
            p.name AS pet_name, u.name AS user_name, u.email
     FROM current_health_records c
     JOIN pets  p ON p.id = c.pet_id
     JOIN users u ON u.id = p.owner_id
     WHERE c.next_due_date IS NOT NULL
       AND c.next_due_date <= CURRENT_DATE + $1::int
       AND u.is_active`,
    [DAYS_BEFORE]
  );

  let created = 0;
  for (const row of due.rows) {
    // 2) Систем доторх мэдэгдэл. ON CONFLICT DO NOTHING: аль хэдийн байвал алгасна.
    const sys = await pool.query(
      `INSERT INTO reminders (record_id, due_date, channel, status, sent_at)
       VALUES ($1, $2, 'system', 'sent', NOW())
       ON CONFLICT ON CONSTRAINT uq_reminder_once DO NOTHING
       RETURNING id`,
      [row.id, row.next_due_date]
    );
    created += sys.rowCount;

    // 3) Имэйлийн сануулга — эхлээд "pending" төлөвтэй мөр үүсгэнэ
    const mail = await pool.query(
      `INSERT INTO reminders (record_id, due_date, channel, status)
       VALUES ($1, $2, 'email', 'pending')
       ON CONFLICT ON CONSTRAINT uq_reminder_once DO NOTHING
       RETURNING id`,
      [row.id, row.next_due_date]
    );
    if (mail.rowCount === 0) continue; // өмнө нь илгээсэн

    created += 1;
    try {
      await sendEmail(row.email, `🐾 Сануулга: ${row.pet_name} — ${row.name}`, emailText(row));
      await pool.query("UPDATE reminders SET status = 'sent', sent_at = NOW() WHERE id = $1", [mail.rows[0].id]);
    } catch (err) {
      // Илгээж чадаагүй бол "failed" гэж тэмдэглэнэ (админ дараа нь харж болно)
      console.error('Сануулгын имэйл илгээхэд алдаа:', err.message);
      await pool.query("UPDATE reminders SET status = 'failed' WHERE id = $1", [mail.rows[0].id]);
    }
  }
  return created;
}

// Сервер асахад дуудна: шууд нэг удаа шалгаад, дараа нь тогтмол давтана.
function startReminderJob() {
  const tick = () =>
    runReminderCheck()
      .then((n) => { if (n) console.log(`Сануулга: ${n} шинэ сануулга үүслээ.`); })
      .catch((err) => console.error('Сануулгын ажилд алдаа:', err.message || err.code || (err.errors && err.errors[0] && err.errors[0].code)));
  tick();
  setInterval(tick, CHECK_MINUTES * 60 * 1000).unref();
}

module.exports = { runReminderCheck, startReminderJob };
