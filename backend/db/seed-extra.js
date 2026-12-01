// Нэмэлт туршилтын өгөгдөл: танилцуулга, хамгаалалтад сайт "амьд" харагдахын тулд.
// db/init.js-ээс дуудна (бусад өгөгдөл оруулсны дараа).
//   - 2 дахь хэрэглэгч (bold@petapp.mn / User12345)
//   - Зурагтай 8 зар (алдсан, олдсон, эзэндээ буцсан)
//   - Зарын хариунууд (user@petapp.mn-д уншаагүй 🔔 мэдэгдэл болж харагдана)
//   - 2 дахь амьтан (муур) вакцины бүртгэлтэй
//   - Нэмэлт сэтгэгдэл
//
// Зургийг гаднаас татахгүй (зохиогчийн эрх, интернэт шаардлагагүй): sharp-аар
// өнгөт дэвсгэр дээр сарвууны хээтэй энгийн зураг үүсгэж uploads/ хавтсанд хадгална.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const bcrypt = require('bcryptjs');
const { UPLOAD_DIR } = require('../src/utils/upload');

// Сарвууны хээтэй SVG зураг → WebP файл. "/uploads/xxx.webp" хаягийг буцаана.
async function makePhoto(from, to) {
  // Сарвуу: том дэвсгэр + 4 жижиг хуруу (зууван)
  const paw = (x, y, s, o) => `
    <g transform="translate(${x} ${y}) scale(${s})" fill="#fff" fill-opacity="${o}">
      <ellipse cx="0" cy="30" rx="42" ry="36"/>
      <ellipse cx="-48" cy="-22" rx="16" ry="21"/>
      <ellipse cx="-17" cy="-50" rx="16" ry="21"/>
      <ellipse cx="17" cy="-50" rx="16" ry="21"/>
      <ellipse cx="48" cy="-22" rx="16" ry="21"/>
    </g>`;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>
      </linearGradient></defs>
      <rect width="800" height="600" fill="url(#g)"/>
      ${paw(400, 300, 2.2, 0.9)}${paw(130, 120, 0.8, 0.35)}${paw(680, 470, 0.9, 0.35)}${paw(660, 110, 0.6, 0.25)}
    </svg>`;
  const name = 'seed-' + crypto.randomBytes(8).toString('hex') + '.webp';
  await sharp(Buffer.from(svg)).webp({ quality: 80 }).toFile(path.join(UPLOAD_DIR, name));
  return '/uploads/' + name;
}

async function seedExtra(pool) {
  // Өмнөх seed зургуудыг цэвэрлэнэ (db:reset дахин ажиллуулахад хуримтлагдахгүй)
  for (const f of fs.readdirSync(UPLOAD_DIR)) {
    if (f.startsWith('seed-')) fs.unlinkSync(path.join(UPLOAD_DIR, f));
  }

  // 1) Хоёр дахь хэрэглэгч
  const hash = await bcrypt.hash('User12345', 10);
  const bold = (await pool.query(
    `INSERT INTO users (name, email, phone, password_hash, consent_given)
     VALUES ('Болд', 'bold@petapp.mn', '88001122', $1, TRUE) RETURNING id`,
    [hash]
  )).rows[0].id;

  // 2) Анхны 3 зарт зураг нэмнэ
  const first = await pool.query('SELECT id FROM listings ORDER BY id');
  const colors = [['#f6a96b', '#e8772e'], ['#f7d48b', '#e8a33e'], ['#c9a27e', '#8d6748']];
  for (let i = 0; i < first.rows.length; i++) {
    await pool.query('UPDATE listings SET photo = $2 WHERE id = $1', [first.rows[i].id, await makePhoto(...colors[i % colors.length])]);
  }

  // 3) Нэмэлт зарууд: [эзэн, төрөл, амьтан, өнгө, онцлог, байршил, lat, lng, хэдэн өдрийн өмнө, тайлбар, төлөв, өнгө1, өнгө2]
  const more = [
    [bold, 'lost', 'Муур', 'Саарал судалтай', 'Цэнхэр хүзүүвч, хонхтой', 'СХД, 3-р хороо', 47.9285, 106.8520, 1, 'Цонхоор гараад ирээгүй. Маш дөлгөөн, нэрээр нь (Мишка) дуудвал ирдэг.', 'active', '#9fb3c8', '#5d7894'],
    [bold, 'found', 'Нохой', 'Цагаан', 'Жижиг биетэй, ягаан хүзүүвчтэй', 'ЧД, 4-р хороо', 47.9235, 106.9330, 0, 'Дэлгүүрийн гадаа гүйж байсан. Эзэн нь холбогдоно уу.', 'active', '#f3e9dc', '#cdb79e'],
    [2, 'lost', 'Шувуу', 'Ногоон шар', 'Тоть, "Сайн уу" гэж ярьдаг', 'БГД, 5-р хороо', 47.9120, 106.8650, 3, 'Тагтан дээрээс нисээд явчихсан.', 'active', '#a8e063', '#56ab2f'],
    [bold, 'lost', 'Нохой', 'Шар', 'Том биетэй, Лабрадор', 'ХУД, 11-р хороо', 47.8980, 106.8820, 8, 'Олдлоо, баярлалаа! Хамаг тусалсан хүмүүст талархлаа.', 'returned', '#f7d48b', '#d9a441'],
    [2, 'found', 'Туулай', 'Цагаан', 'Улаан нүдтэй', 'СБД, 8-р хороо', 47.9300, 106.9180, 2, 'Хүүхдийн тоглоомын талбайд байсан.', 'active', '#fbc2eb', '#a6c1ee'],
  ];
  for (const m of more) {
    await pool.query(
      `INSERT INTO listings (user_id, type, species, color, features, location, lat, lng, event_date, description, status, photo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CURRENT_DATE - $9::int, $10, $11, $12)`,
      [...m.slice(0, 11), await makePhoto(m[11], m[12])]
    );
  }

  // 4) Хариунууд: Болд → user@petapp.mn-ийн "алдсан нохой" зарт (уншаагүй → 🔔 дээр харагдана)
  const lostDog = (await pool.query("SELECT id FROM listings WHERE user_id = 2 AND type = 'lost' AND species = 'Нохой' ORDER BY id LIMIT 1")).rows[0].id;
  const boldCat = (await pool.query(`SELECT id FROM listings WHERE user_id = $1 AND species = 'Муур'`, [bold])).rows[0].id;
  await pool.query(
    `INSERT INTO listing_replies (listing_id, user_id, message, created_at) VALUES
       ($1, $3, 'Өчигдөр орой 13-р хорооллын автобусны буудлын ойролцоо улаан хүзүүвчтэй хар цагаан нохой харсан.', NOW() - INTERVAL '5 hours'),
       ($1, $3, 'Дахин харвал зураг аваад явуулъя.', NOW() - INTERVAL '1 hour'),
       ($2, 2, 'Манай байрны орцонд саарал муур харагдсан, 3-р хороо. Шалгаад үзээрэй.', NOW() - INTERVAL '2 hours')`,
    [lostDog, boldCat, bold]
  );

  // 5) Хоёр дахь амьтан: муур (туулгын хугацаа 5 хоногийн дараа)
  const cat = (await pool.query(
    `INSERT INTO pets (owner_id, name, species, breed, gender, birth_date, color, card_token, photo)
     VALUES (2, 'Мийо', 'Муур', 'Британ богино үстэй', 'female', CURRENT_DATE - 500, 'Саарал', $1, $2) RETURNING id`,
    [crypto.randomBytes(16).toString('hex'), await makePhoto('#bfc8d6', '#7d8aa0')]
  )).rows[0].id;
  await pool.query(
    `INSERT INTO health_records (pet_id, rule_id, type, name, date, next_due_date)
     SELECT $1, r.id, r.type, r.name, CURRENT_DATE - x.ago, CURRENT_DATE - x.ago + r.interval_days
     FROM vaccine_rules r
     JOIN (VALUES ('Галзуугийн вакцин', 200), ('Гадрын туулга (бөөс, хачиг)', 25)) AS x(name, ago) ON x.name = r.name`,
    [cat]
  );
  // Бобо нохойд зураг
  await pool.query("UPDATE pets SET photo = $1 WHERE name = 'Бобо'", [await makePhoto('#f6a96b', '#c95f1a')]);

  // 6) Болдын сэтгэгдлүүд
  await pool.query(
    `INSERT INTO reviews (provider_id, user_id, rating, comment) VALUES
       (1, $1, 5, 'Шөнө яаралтай очиход ч сайн хүлээж авсан. Баярлалаа!'),
       (3, $1, 4, '24 цаг ажилладаг нь их тус болсон. Үнэ арай өндөр.'),
       (6, $1, 5, 'Ажлын өдрүүдэд нохойгоо өнжүүлдэг. Өдөр бүр зураг илгээдэг нь их таалагдсан.')`,
    [bold]
  );
}

module.exports = { seedExtra, SEED_EMAILS: ['admin@petapp.mn', 'user@petapp.mn', 'bold@petapp.mn'] };
