// Өгөгдлийн санг эхнээс нь үүсгэж, анхны өгөгдөл (seed) оруулах скрипт.
// Ажиллуулах: npm run db:init
// АНХААР: бүх хүснэгтийг устгаад дахин үүсгэнэ!
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const pool = require('../src/db');

async function main() {
  // 1) Схемийг ажиллуулна
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  console.log('Схем үүслээ.');

  // 2) Админ хэрэглэгч (нууц үгийг bcrypt-ээр хэшилнэ)
  const adminHash = await bcrypt.hash('Admin12345', 10);
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role, consent_given)
     VALUES ($1, $2, $3, 'admin', TRUE)`,
    ['Админ', 'admin@petapp.mn', adminHash]
  );

  // 3) Туршилтын энгийн хэрэглэгч
  const userHash = await bcrypt.hash('User12345', 10);
  await pool.query(
    `INSERT INTO users (name, email, phone, password_hash, consent_given)
     VALUES ($1, $2, $3, $4, TRUE)`,
    ['Туршилтын хэрэглэгч', 'user@petapp.mn', '99112233', userHash]
  );

  // 4) Вакцин, туулгын үндсэн дүрэм (UC-08.8)
  await pool.query(`
    INSERT INTO vaccine_rules (type, name, interval_days) VALUES
      ('vaccine',   'Галзуугийн вакцин',        365),
      ('vaccine',   'Иж бүрэн вакцин (DHPPi)',  365),
      ('deworming', 'Дотрын туулга',            90),
      ('deworming', 'Гадрын туулга (бөөс, хачиг)', 30)
  `);

  // 5) Жишээ зарууд (user@petapp.mn хэрэглэгчийн нэр дээр)
  await pool.query(`
    INSERT INTO listings (user_id, type, species, color, features, location, lat, lng, event_date, description) VALUES
      (2, 'lost',  'Нохой', 'Хар цагаан', 'Улаан хүзүүвчтэй, нэр нь Бобо', 'БЗД, 13-р хороолол', 47.9185, 106.9580, CURRENT_DATE - 2, 'Орой зугаалж байгаад алга болсон. Олсон хүн холбогдоно уу.'),
      (2, 'found', 'Муур',  'Шар',        'Баруун чих нь тасархай',        'СБД, 1-р хороолол',  47.9240, 106.9050, CURRENT_DATE - 1, 'Орцонд суугаад байсан, одоогоор манайд байгаа.'),
      (2, 'lost',  'Нохой', 'Бор',        'Жижиг биетэй, пудель',          'ХУД, Зайсан',        47.8890, 106.9150, CURRENT_DATE - 5, NULL)
  `);

  // 6) Жишээ амьтан, вакцин/туулгын бүртгэл (UC-05) — сануулга шууд харагдахаар:
  //    - Галзуу: 362 хоногийн өмнө хийлгэсэн → 3 хоногийн дараа хугацаа нь болно
  //    - Дотрын туулга: 100 хоногийн өмнө → 10 хоногоор хэтэрсэн
  //    - Иж бүрэн вакцин: 2 сарын өмнө → хугацаа хол байгаа
  const crypto = require('crypto');
  const pet = await pool.query(
    `INSERT INTO pets (owner_id, name, species, breed, gender, birth_date, color, notes, card_token)
     VALUES (2, 'Бобо', 'Нохой', 'Хотоша', 'male', CURRENT_DATE - 1100, 'Хар цагаан',
             'Тахианы маханд харшилтай', $1)
     RETURNING id`,
    [crypto.randomBytes(16).toString('hex')]
  );
  await pool.query(
    `INSERT INTO health_records (pet_id, rule_id, type, name, date, next_due_date)
     SELECT $1, r.id, r.type, r.name, CURRENT_DATE - x.ago, CURRENT_DATE - x.ago + r.interval_days
     FROM vaccine_rules r
     JOIN (VALUES ('Галзуугийн вакцин', 362),
                  ('Дотрын туулга', 100),
                  ('Иж бүрэн вакцин (DHPPi)', 60)) AS x(name, ago) ON x.name = r.name`,
    [pet.rows[0].id]
  );

  console.log('Анхны өгөгдөл орлоо.');
  console.log('  Админ:      admin@petapp.mn / Admin12345');
  console.log('  Хэрэглэгч:  user@petapp.mn  / User12345');
  await pool.end();
}

main().catch((err) => {
  console.error('Алдаа:', err.message);
  process.exit(1);
});
