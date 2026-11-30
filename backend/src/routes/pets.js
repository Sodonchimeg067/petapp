// =====================================================================
// UC-05: Амьтны профайл, вакцин/туулгын бүртгэл, дижитал карт
//   UC-05.1  Амьтны профайл нэмэх, засах, устгах (зурагтай)
//   UC-05.2  Вакцин, туулгын бүртгэл хөтлөх (дараагийн хугацааг дүрмээр тооцно)
//   UC-05.3  Дижитал карт: QR кодоор нийтэд харуулах, холбоосыг шинэчлэх
// Сануулга (UC-05.4) нь routes/reminders.js болон jobs/reminders.js-д бий.
// =====================================================================
const crypto = require('crypto');
const express = require('express');
const QRCode = require('qrcode');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const optionalAuth = require('../middleware/optionalAuth');
const { upload, saveImage, deleteImage } = require('../utils/upload');
const { isText, isDate, todayStr } = require('../utils/validate');

const router = express.Router();

const GENDERS = ['male', 'female', 'unknown'];
const RECORD_TYPES = ['vaccine', 'deworming'];

// Дижитал картын нийтийн холбоосын санамсаргүй түлхүүр (32 тэмдэгт).
// Таахад бараг боломжгүй тул ID-аас ялгаатай нь бусдад дамжуулж болно.
function newCardToken() {
  return crypto.randomBytes(16).toString('hex');
}

// Зураг өөр газар (зар) ашиглагдаагүй бол л файлыг устгана.
// Зар нийтлэхдээ амьтны зургийг ашиглаж болдог тул (UC-06.3) шалгах хэрэгтэй.
async function deletePetPhotoIfUnused(photo) {
  if (!photo) return;
  const r = await pool.query('SELECT 1 FROM listings WHERE photo = $1 LIMIT 1', [photo]);
  if (!r.rows[0]) deleteImage(photo);
}

// Маягтаас ирсэн амьтны мэдээллийг шалгана. Алдаа байвал { error }.
function readPetForm(body) {
  const f = {
    name: (body.name || '').trim(),
    species: (body.species || '').trim(),
    breed: (body.breed || '').trim() || null,
    gender: body.gender || 'unknown',
    birth_date: body.birth_date || null,
    color: (body.color || '').trim() || null,
    notes: (body.notes || '').trim() || null,
  };
  if (!isText(f.name, 100)) return { error: 'Амьтны нэрийг оруулна уу (100 тэмдэгт хүртэл).' };
  if (!isText(f.species, 30)) return { error: 'Амьтны төрлийг сонгоно уу.' };
  if (f.breed && f.breed.length > 100) return { error: 'Үүлдэр 100 тэмдэгтээс ихгүй.' };
  if (!GENDERS.includes(f.gender)) return { error: 'Хүйс буруу байна.' };
  if (f.color && f.color.length > 50) return { error: 'Өнгө 50 тэмдэгтээс ихгүй.' };
  if (f.notes && f.notes.length > 500) return { error: 'Тэмдэглэл 500 тэмдэгтээс ихгүй.' };
  if (f.birth_date && (!isDate(f.birth_date) || f.birth_date > todayStr())) {
    return { error: 'Төрсөн огноог зөв оруулна уу (ирээдүйн огноо байж болохгүй).' };
  }
  return { data: f };
}

// Амьтныг ID-аар авч, эзэмшигч мөн эсэхийг шалгах туслах функц
async function getOwnPet(id, userId) {
  const petId = Number(id);
  if (!Number.isInteger(petId)) return { status: 404, error: 'Амьтан олдсонгүй.' };
  const r = await pool.query('SELECT * FROM pets WHERE id = $1', [petId]);
  const pet = r.rows[0];
  if (!pet) return { status: 404, error: 'Амьтан олдсонгүй.' };
  if (pet.owner_id !== userId) return { status: 403, error: 'Зөвхөн өөрийн амьтны мэдээллийг үзэх, өөрчлөх боломжтой.' };
  return { pet };
}

// Амьтны бүх бүртгэлийг (шинэ нь эхэнд) авна.
// is_current: тухайн вакцин/туулгын хамгийн сүүлийн бүртгэл мөн эсэх
// days_left:  дараагийн хугацаа хүртэл үлдсэн хоног (хэтэрсэн бол сөрөг)
async function getRecords(petId) {
  const r = await pool.query(
    `SELECT hr.id, hr.rule_id, hr.type, hr.name, hr.date, hr.next_due_date,
            (hr.next_due_date - CURRENT_DATE) AS days_left,
            EXISTS (SELECT 1 FROM current_health_records c WHERE c.id = hr.id) AS is_current
     FROM health_records hr
     WHERE hr.pet_id = $1
     ORDER BY hr.date DESC, hr.id DESC`,
    [petId]
  );
  return r.rows;
}

// Хөтөч рүү илгээх амьтны мэдээлэл (owner_id зэрэг дотоод талбарыг нуух)
function toPet(row) {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    breed: row.breed,
    gender: row.gender,
    birth_date: row.birth_date,
    color: row.color,
    notes: row.notes,
    photo: row.photo,
    created_at: row.created_at,
  };
}

// ---------------------------------------------------------------
// UC-05.3 Дижитал карт — НИЙТИЙН хэсэг (нэвтрэх шаардлагагүй)
// Эдгээр нь /:id маршрутаас ӨМНӨ байх ёстой, эс бөгөөс "card"-ыг ID гэж ойлгоно.
// ---------------------------------------------------------------

// GET /api/pets/card/:token — QR уншуулсан хүнд амьтны картыг харуулна.
// Жишээ нь амьтан төөрөхөд олсон хүн хүзүүвч дээрх QR-ийг уншуулж эзнийг олно.
router.get('/card/:token', optionalAuth, async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT p.*, u.name AS owner_name, u.phone AS owner_phone, u.consent_given
       FROM pets p JOIN users u ON u.id = p.owner_id
       WHERE p.card_token = $1 AND u.is_active`,
      [String(req.params.token)]
    );
    const pet = r.rows[0];
    if (!pet) return res.status(404).json({ error: 'Карт олдсонгүй эсвэл холбоос хүчингүй болсон.' });

    const isOwner = !!req.user && req.user.id === pet.owner_id;
    res.json({
      pet: toPet(pet),
      records: await getRecords(pet.id),
      owner_name: pet.owner_name,
      // NFR-16: Утсыг зөвхөн нэвтэрсэн хэрэглэгчид, эзэн зөвшөөрөл өгсөн үед харуулна
      owner_phone: req.user && pet.consent_given ? pet.owner_phone : null,
      is_owner: isOwner,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/pets/card/:token/qr — Картын холбоосыг QR код (PNG) болгоно.
// <img> таг Authorization толгой илгээж чаддаггүй тул ID биш токеноор авна.
router.get('/card/:token/qr', async (req, res, next) => {
  try {
    const r = await pool.query('SELECT id FROM pets WHERE card_token = $1', [String(req.params.token)]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Карт олдсонгүй.' });
    const url = `${process.env.APP_URL}/pet-card.html?token=${encodeURIComponent(req.params.token)}`;
    const png = await QRCode.toBuffer(url, { width: 400, margin: 1 });
    res.type('png').send(png);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// Доорх бүх маршрут зөвхөн нэвтэрсэн хэрэглэгчид зориулагдсан
// ---------------------------------------------------------------
router.use(requireAuth);

// GET /api/pets — Миний амьтдын жагсаалт (UC-05.1)
// Амьтан бүрт хамгийн ойрын дараагийн хугацааг (next_due) хамт буцаана.
router.get('/', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT p.*,
              nd.next_due_date AS next_due_date,
              nd.name          AS next_due_name,
              (nd.next_due_date - CURRENT_DATE) AS days_left
       FROM pets p
       LEFT JOIN LATERAL (
         SELECT c.next_due_date, c.name
         FROM current_health_records c
         WHERE c.pet_id = p.id AND c.next_due_date IS NOT NULL
         ORDER BY c.next_due_date
         LIMIT 1
       ) nd ON TRUE
       WHERE p.owner_id = $1
       ORDER BY p.created_at`,
      [req.user.id]
    );
    res.json(r.rows.map((row) => ({
      ...toPet(row),
      next_due_date: row.next_due_date,
      next_due_name: row.next_due_name,
      days_left: row.days_left,
    })));
  } catch (err) {
    next(err);
  }
});

// POST /api/pets — Шинэ амьтан нэмэх (multipart/form-data: талбарууд + photo)
router.post('/', upload.single('photo'), async (req, res, next) => {
  try {
    const { data, error } = readPetForm(req.body);
    if (error) return res.status(400).json({ error });

    const photo = await saveImage(req.file);
    const r = await pool.query(
      `INSERT INTO pets (owner_id, name, species, breed, gender, birth_date, color, notes, photo, card_token)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [req.user.id, data.name, data.species, data.breed, data.gender, data.birth_date,
       data.color, data.notes, photo, newCardToken()]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    next(err);
  }
});

// GET /api/pets/:id — Амьтны профайл + бүх бүртгэл (зөвхөн эзэн)
router.get('/:id', async (req, res, next) => {
  try {
    const own = await getOwnPet(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });
    res.json({
      ...toPet(own.pet),
      card_token: own.pet.card_token, // эзэнд л картын холбоосыг харуулна
      records: await getRecords(own.pet.id),
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/pets/:id — Амьтны мэдээлэл засах
router.put('/:id', upload.single('photo'), async (req, res, next) => {
  try {
    const own = await getOwnPet(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });

    const { data, error } = readPetForm(req.body);
    if (error) return res.status(400).json({ error });

    // Шинэ зураг оруулсан бол хуучныг нь (зарт ашиглагдаагүй бол) устгана
    let photo = own.pet.photo;
    if (req.file) {
      photo = await saveImage(req.file);
      await deletePetPhotoIfUnused(own.pet.photo);
    }

    await pool.query(
      `UPDATE pets SET name=$2, species=$3, breed=$4, gender=$5, birth_date=$6,
         color=$7, notes=$8, photo=$9
       WHERE id = $1`,
      [own.pet.id, data.name, data.species, data.breed, data.gender, data.birth_date,
       data.color, data.notes, photo]
    );
    res.json({ id: own.pet.id });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/pets/:id — Амьтныг устгах.
// ON DELETE CASCADE тул вакцины бүртгэл, сануулга хамт устна.
// Зарууд устахгүй (pet_id нь NULL болно).
router.delete('/:id', async (req, res, next) => {
  try {
    const own = await getOwnPet(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });
    await pool.query('DELETE FROM pets WHERE id = $1', [own.pet.id]);
    await deletePetPhotoIfUnused(own.pet.photo);
    res.json({ message: 'Амьтны профайл устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/pets/:id/card-token — Картын холбоосыг шинэчлэх.
// Хуучин QR код, холбоос ажиллахаа болино (хувийн нууцлал).
router.post('/:id/card-token', async (req, res, next) => {
  try {
    const own = await getOwnPet(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });
    const token = newCardToken();
    await pool.query('UPDATE pets SET card_token = $2 WHERE id = $1', [own.pet.id, token]);
    res.json({ card_token: token });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// UC-05.2 Вакцин, туулгын бүртгэл
// ---------------------------------------------------------------

// Бүртгэлийн маягтыг шалгаж, дүрмээс нэр/төрөл/дараагийн хугацааг бөглөнө.
//   rule_id өгсөн бол: нэр, төрлийг дүрмээс авна. next_due_date хоосон бол
//                      date + interval_days гэж автоматаар тооцно.
//   rule_id байхгүй бол: хэрэглэгч нэр, төрлийг өөрөө бичнэ (жишээ нь эмчийн
//                      зөвлөсөн өөр вакцин). next_due_date заавал биш.
async function readRecordForm(body) {
  const f = {
    rule_id: body.rule_id ? Number(body.rule_id) : null,
    type: body.type,
    name: (body.name || '').trim(),
    date: body.date,
    next_due_date: body.next_due_date || null,
  };
  if (!isDate(f.date) || f.date > todayStr()) {
    return { error: 'Хийлгэсэн огноог зөв оруулна уу (ирээдүйн огноо байж болохгүй).' };
  }

  if (f.rule_id) {
    const r = await pool.query('SELECT * FROM vaccine_rules WHERE id = $1', [f.rule_id]);
    const rule = r.rows[0];
    if (!rule) return { error: 'Сонгосон вакцин/туулга олдсонгүй.' };
    f.type = rule.type;
    f.name = rule.name;
    if (!f.next_due_date) {
      // Огноог UTC-ээр тооцвол цагийн бүсээс болж өдөр зөрөхгүй
      const d = new Date(f.date + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() + rule.interval_days);
      f.next_due_date = d.toISOString().slice(0, 10);
    }
  } else {
    if (!RECORD_TYPES.includes(f.type)) return { error: 'Төрлийг сонгоно уу (вакцин / туулга).' };
    if (!isText(f.name, 100)) return { error: 'Вакцин/туулгын нэрийг оруулна уу.' };
  }

  if (f.next_due_date && (!isDate(f.next_due_date) || f.next_due_date <= f.date)) {
    return { error: 'Дараагийн хугацаа нь хийлгэсэн огнооноос хойш байх ёстой.' };
  }
  return { data: f };
}

// Шинэ бүртгэл нэмэгдэхэд тухайн вакцины ХУУЧИН бүртгэлийн уншаагүй
// сануулгыг "уншсан" болгоно. (Вакцинаа хийлгэсэн бол хуучин сануулга хэрэггүй.)
async function closeOldReminders(petId, name, keepRecordId) {
  await pool.query(
    `UPDATE reminders SET read_at = NOW()
     WHERE read_at IS NULL
       AND record_id IN (SELECT id FROM health_records
                         WHERE pet_id = $1 AND LOWER(name) = LOWER($2) AND id <> $3)`,
    [petId, name, keepRecordId]
  );
}

// Бүртгэлийг ID-аар авч, тухайн амьтных мөн эсэхийг шалгана
async function getRecord(petId, recordId) {
  const r = await pool.query('SELECT * FROM health_records WHERE id = $1 AND pet_id = $2', [Number(recordId) || 0, petId]);
  return r.rows[0];
}

// GET /api/pets/:id/records — Бүртгэлийн жагсаалт
router.get('/:id/records', async (req, res, next) => {
  try {
    const own = await getOwnPet(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });
    res.json(await getRecords(own.pet.id));
  } catch (err) {
    next(err);
  }
});

// POST /api/pets/:id/records — Вакцин/туулга бүртгэх
router.post('/:id/records', async (req, res, next) => {
  try {
    const own = await getOwnPet(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });

    const { data, error } = await readRecordForm(req.body);
    if (error) return res.status(400).json({ error });

    const r = await pool.query(
      `INSERT INTO health_records (pet_id, rule_id, type, name, date, next_due_date)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [own.pet.id, data.rule_id, data.type, data.name, data.date, data.next_due_date]
    );
    await closeOldReminders(own.pet.id, data.name, r.rows[0].id);
    res.status(201).json({ id: r.rows[0].id, next_due_date: data.next_due_date });
  } catch (err) {
    next(err);
  }
});

// PUT /api/pets/:id/records/:recordId — Бүртгэл засах (буруу оруулсан огноо гэх мэт)
router.put('/:id/records/:recordId', async (req, res, next) => {
  try {
    const own = await getOwnPet(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });
    const record = await getRecord(own.pet.id, req.params.recordId);
    if (!record) return res.status(404).json({ error: 'Бүртгэл олдсонгүй.' });

    const { data, error } = await readRecordForm(req.body);
    if (error) return res.status(400).json({ error });

    await pool.query(
      `UPDATE health_records SET rule_id=$2, type=$3, name=$4, date=$5, next_due_date=$6
       WHERE id = $1`,
      [record.id, data.rule_id, data.type, data.name, data.date, data.next_due_date]
    );
    // Хугацаа өөрчлөгдсөн бол хуучин хугацааны уншаагүй сануулгыг хаана.
    // Шинэ хугацаанд нь сануулгын ажил дахин шинэ сануулга үүсгэнэ.
    await pool.query(
      `UPDATE reminders SET read_at = NOW()
       WHERE record_id = $1 AND read_at IS NULL AND due_date IS DISTINCT FROM $2::date`,
      [record.id, data.next_due_date]
    );
    res.json({ id: record.id, next_due_date: data.next_due_date });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/pets/:id/records/:recordId — Бүртгэл устгах (сануулга нь хамт устна)
router.delete('/:id/records/:recordId', async (req, res, next) => {
  try {
    const own = await getOwnPet(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });
    const record = await getRecord(own.pet.id, req.params.recordId);
    if (!record) return res.status(404).json({ error: 'Бүртгэл олдсонгүй.' });
    await pool.query('DELETE FROM health_records WHERE id = $1', [record.id]);
    res.json({ message: 'Бүртгэл устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
