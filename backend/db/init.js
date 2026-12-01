// Өгөгдлийн санг эхнээс нь үүсгэж, анхны өгөгдөл (seed) оруулах скрипт.
//   npm run db:init   — хоосон өгөгдлийн санд (анх удаа) үүсгэнэ
//   npm run db:reset  — БҮХ өгөгдлийг устгаад дахин үүсгэнэ (--force)
// АНХААР: бүх хүснэгтийг устгаад дахин үүсгэдэг тул бодит хэрэглэгчийн өгөгдөлтэй
// санд --force-гүйгээр ажиллахгүй (санамсаргүй устгахаас хамгаална).
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const pool = require('../src/db');
const { seedExtra, SEED_EMAILS } = require('./seed-extra');

// Туршилтын бус хэрэглэгч бүртгэгдсэн эсэх (users хүснэгт байхгүй бол false)
async function hasRealUsers() {
  const t = await pool.query("SELECT to_regclass('public.users') AS t");
  if (!t.rows[0].t) return false;
  const r = await pool.query('SELECT COUNT(*)::int AS n FROM users WHERE NOT (email = ANY($1))', [SEED_EMAILS]);
  return r.rows[0].n > 0;
}

async function main() {
  // 0) Хамгаалалт: бодит хэрэглэгчтэй санг --force-гүйгээр устгахгүй
  if (!process.argv.includes('--force') && (await hasRealUsers())) {
    console.error('\nАНХААР: Өгөгдлийн санд бүртгүүлсэн хэрэглэгчид байна.');
    console.error('Энэ скрипт БҮХ өгөгдлийг (хэрэглэгч, амьтан, зар...) устгана.');
    console.error('Үнэхээр устгах бол:  npm run db:reset\n');
    await pool.end();
    process.exit(1);
  }

  // 1) Схемийг ажиллуулна
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  // Үндсэн схемийн дараа migration-уудыг (db/migrations/) ажиллуулна
  await require('./migrate').runMigrations(pool, () => {});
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

  // 7) Жишээ үйлчилгээний газрууд (UC-02). АНХААР: нэр, утас, үнэ нь ЗОХИОМОЛ,
  //    бодит байгууллагатай холбоогүй — зөвхөн туршилт, танилцуулгад зориулсан.
  await pool.query(`
    INSERT INTO service_providers (name, category, address, phone, work_hours, lat, lng) VALUES
      ('Сарвуу мал эмнэлэг',        'clinic',   'СБД, 1-р хороо, Энхтайваны өргөн чөлөө', '70110001', 'Да-Ба 09:00-19:00, Бя 10:00-16:00', 47.9180, 106.9120),
      ('Эрүүл Тэжээвэр клиник',     'clinic',   'БЗД, 13-р хороолол',                     '70110002', 'Өдөр бүр 09:00-21:00',               47.9195, 106.9600),
      ('Хотхон мал эмнэлэг 24/7',   'clinic',   'ХУД, 15-р хороо',                        '70110003', '24 цаг',                             47.8950, 106.8900),
      ('Зөөлөн Үс салон',           'grooming', 'СБД, 3-р хороо',                         '70110004', 'Да-Ня 10:00-20:00',                  47.9250, 106.9200),
      ('Цэвэрхэн Сарвуу гоо сайхан','grooming', 'ЧД, 4-р хороо',                          '70110005', 'Да-Ба 10:00-19:00',                  47.9220, 106.9350),
      ('Дулаан Гэр өдөр өнжүүлэх',  'boarding', 'ХУД, Зайсан',                            '70110006', 'Өдөр бүр 08:00-22:00',               47.8850, 106.9150),
      ('Найрсаг Хөлс зочид буудал', 'boarding', 'БГД, 3-р хороо',                         '70110007', 'Өдөр бүр 09:00-20:00',               47.9150, 106.8600),
      ('Тэжээвэр Дэлгүүр',          'shop',     'СХД, 1-р хороо',                         '70110008', 'Да-Ня 10:00-21:00',                  47.9300, 106.8500)
  `);
  await pool.query(`
    INSERT INTO price_items (provider_id, service_name, source, price) VALUES
      (1, 'Галзуугийн вакцин', 'Газрын үнийн жагсаалт', 25000),
      (1, 'Иж бүрэн вакцин (DHPPi)', 'Газрын үнийн жагсаалт', 45000),
      (1, 'Үзлэг', 'Газрын үнийн жагсаалт', 20000),
      (1, 'Ариутгал (муур)', 'Утсаар лавласан', 120000),
      (2, 'Галзуугийн вакцин', 'Утсаар лавласан', 20000),
      (2, 'Иж бүрэн вакцин (DHPPi)', 'Утсаар лавласан', 50000),
      (2, 'Үзлэг', 'Утсаар лавласан', 15000),
      (2, 'Дотрын туулга', 'Утсаар лавласан', 10000),
      (3, 'Галзуугийн вакцин', 'Фэйсбүүк хуудас', 30000),
      (3, 'Үзлэг', 'Фэйсбүүк хуудас', 25000),
      (3, 'Яаралтай тусламж (шөнө)', 'Фэйсбүүк хуудас', 60000),
      (3, 'Дотрын туулга', 'Фэйсбүүк хуудас', 12000),
      (4, 'Үс засах (жижиг нохой)', 'Газрын үнийн жагсаалт', 35000),
      (4, 'Угаах, хатаах', 'Газрын үнийн жагсаалт', 25000),
      (5, 'Үс засах (жижиг нохой)', 'Утсаар лавласан', 30000),
      (5, 'Хумс авах', 'Утсаар лавласан', 8000),
      (6, 'Өдөр өнжүүлэх (нохой)', 'Газрын үнийн жагсаалт', 30000),
      (6, 'Өдөр өнжүүлэх (муур)', 'Газрын үнийн жагсаалт', 20000),
      (7, 'Өдөр өнжүүлэх (нохой)', 'Утсаар лавласан', 35000),
      (8, 'Дотрын туулга', 'Дэлгүүрийн үнэ', 8000),
      (8, 'Гадрын туулга (дусал)', 'Дэлгүүрийн үнэ', 18000)
  `);
  await pool.query(`
    INSERT INTO reviews (provider_id, user_id, rating, comment) VALUES
      (1, 2, 5, 'Эмч нь маш анхааралтай, юу хийж байгаагаа тайлбарлаж өгсөн.'),
      (2, 2, 4, 'Үнэ боломжийн, гэхдээ орой дараалал их байсан.'),
      (4, 2, 5, 'Нохойг маань их гоё засаж өгсөн.'),
      (1, 1, 4, 'Цэвэрхэн, тохилог орчинтой.')
  `);

  // 8) Жишээ зөвлөгөө, нийтлэлүүд (UC-03) — db/seed-articles.js
  await require('./seed-articles').seedArticles(pool);

  // 9) Нэмэлт: 2 дахь хэрэглэгч, зурагтай зарууд, хариу, 2 дахь амьтан (db/seed-extra.js)
  await seedExtra(pool);

  console.log('Анхны өгөгдөл орлоо.');
  console.log('  Админ:      admin@petapp.mn / Admin12345');
  console.log('  Хэрэглэгч:  user@petapp.mn  / User12345');
  console.log('  Хэрэглэгч:  bold@petapp.mn  / User12345');
  console.log('  Малын эмч:  expert@petapp.mn / User12345');
  await pool.end();
}

main().catch((err) => {
  console.error('Алдаа:', err.message);
  process.exit(1);
});
