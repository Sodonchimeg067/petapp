// =====================================================================
// Байгууллагын хэсэг (UC-02 өргөтгөл) — зөвхөн 'org' эрхтэй хэрэглэгч
//   1) Шинэ газар бүртгэх → 'pending', админ зөвшөөрсний дараа нийтлэгдэнэ
//   2) "Энэ миний байгууллага" — админы оруулсан газрыг эзэмших хүсэлт
//   3) Өөрийн газрын мэдээлэл, зураг, үнийг шинэчлэх, статистик харах
// Нэг байгууллагын бүртгэл нэг газар эзэмшинэ.
// =====================================================================
const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const { upload, saveImage, deleteImage } = require('../utils/upload');
const { readProviderForm, readRegistration } = require('../utils/providerForm');
const { isText } = require('../utils/validate');

const router = express.Router();

// Зөвхөн байгууллагын бүртгэлтэй хэрэглэгч
function requireOrg(req, res, next) {
  if (req.user.role !== 'org') {
    return res.status(403).json({ error: 'Энэ хэсэг зөвхөн байгууллагын бүртгэлд зориулагдсан.' });
  }
  next();
}
router.use(requireAuth, requireOrg);

// Миний эзэмшдэг газар (төлөвөөс үл хамааран)
async function myProvider(userId) {
  const r = await pool.query('SELECT * FROM service_providers WHERE owner_id = $1', [userId]);
  return r.rows[0];
}

// Хүлээгдэж буй "эзэмших" хүсэлт
async function myPendingClaim(userId) {
  const r = await pool.query(
    `SELECT c.*, sp.name AS provider_name FROM provider_claims c
     JOIN service_providers sp ON sp.id = c.provider_id
     WHERE c.user_id = $1 ORDER BY c.created_at DESC LIMIT 1`,
    [userId]
  );
  return r.rows[0];
}

// ---------------------------------------------------------------
// GET /api/org/me — Самбарын бүх мэдээлэл:
//   { provider, prices, stats, claim }  (provider нь null байж болно)
// ---------------------------------------------------------------
router.get('/me', async (req, res, next) => {
  try {
    const p = await myProvider(req.user.id);
    const claim = await myPendingClaim(req.user.id);
    if (!p) return res.json({ provider: null, prices: [], stats: null, claim: claim || null });

    const prices = await pool.query('SELECT * FROM price_items WHERE provider_id = $1 ORDER BY service_name', [p.id]);
    const stats = await pool.query(
      `SELECT ROUND(AVG(rating)::numeric, 1)::float8 AS avg_rating, COUNT(*)::int AS review_count,
              COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '30 days')::int AS reviews_month
       FROM reviews WHERE provider_id = $1 AND status = 'visible'`,
      [p.id]
    );
    const recent = await pool.query(
      `SELECT rv.rating, rv.comment, rv.created_at, u.name AS author_name
       FROM reviews rv JOIN users u ON u.id = rv.user_id
       WHERE rv.provider_id = $1 AND rv.status = 'visible'
       ORDER BY rv.created_at DESC LIMIT 5`,
      [p.id]
    );
    res.json({
      provider: { ...p, lat: Number(p.lat), lng: Number(p.lng) },
      prices: prices.rows,
      stats: { ...stats.rows[0], view_count: p.view_count, recent_reviews: recent.rows },
      claim: claim || null,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// POST /api/org/provider — Шинэ газар бүртгэх (multipart: талбарууд + photo)
// ---------------------------------------------------------------
router.post('/provider', upload.single('photo'), async (req, res, next) => {
  try {
    if (await myProvider(req.user.id)) return res.status(409).json({ error: 'Та аль хэдийн байгууллага бүртгэсэн байна.' });
    const claim = await myPendingClaim(req.user.id);
    if (claim && claim.status === 'pending') {
      return res.status(409).json({ error: 'Танд шийдвэрлэгдээгүй "эзэмших" хүсэлт байна.' });
    }

    const { data, error } = readProviderForm(req.body, { org: true });
    if (error) return res.status(400).json({ error });
    const photo = await saveImage(req.file);

    const r = await pool.query(
      `INSERT INTO service_providers
         (name, category, address, phone, work_hours, description, lat, lng,
          registration_no, license_no, photo, owner_id, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending') RETURNING id`,
      [data.name, data.category, data.address, data.phone, data.work_hours, data.description,
       data.lat, data.lng, data.registration_no, data.license_no, photo, req.user.id]
    );
    res.status(201).json({ id: r.rows[0].id, message: 'Бүртгэл илгээгдлээ. Админ шалгаж баталгаажуулсны дараа нийтэд харагдана.' });
  } catch (err) {
    // Нэг хэрэглэгч зэрэг хоёр хүсэлт илгээвэл UNIQUE (owner_id) барина
    if (err.code === '23505') return res.status(409).json({ error: 'Та аль хэдийн байгууллага бүртгэсэн байна.' });
    next(err);
  }
});

// ---------------------------------------------------------------
// PUT /api/org/provider — Мэдээллээ шинэчлэх
//   - Татгалзсан бүртгэлийг засвал дахин 'pending' болж админд очно
//   - Баталгаажсан газрын улсын бүртгэлийн дугаарыг өөрчлөх боломжгүй
//     (өөр байгууллага болж хувирахаас сэргийлнэ)
// ---------------------------------------------------------------
router.put('/provider', upload.single('photo'), async (req, res, next) => {
  try {
    const p = await myProvider(req.user.id);
    if (!p) return res.status(404).json({ error: 'Байгууллага бүртгээгүй байна.' });

    // Баталгаажсан бол бүртгэлийн дугаарыг хуучнаар нь үлдээнэ
    const body = p.status === 'approved'
      ? { ...req.body, registration_no: p.registration_no || req.body.registration_no, license_no: req.body.license_no }
      : req.body;
    const { data, error } = readProviderForm(body, { org: true });
    if (error) return res.status(400).json({ error });

    let photo = p.photo;
    if (req.file) photo = await saveImage(req.file);
    else if (req.body.remove_photo === '1') photo = null;

    const status = p.status === 'rejected' ? 'pending' : p.status;
    await pool.query(
      `UPDATE service_providers SET name=$2, category=$3, address=$4, phone=$5, work_hours=$6,
         description=$7, lat=$8, lng=$9, registration_no=$10, license_no=$11, photo=$12,
         status=$13::varchar, review_note = CASE WHEN $13::varchar = 'pending' THEN NULL ELSE review_note END,
         updated_at = NOW()
       WHERE id = $1`,
      [p.id, data.name, data.category, data.address, data.phone, data.work_hours, data.description,
       data.lat, data.lng, data.registration_no, data.license_no, photo, status]
    );
    if (photo !== p.photo) deleteImage(p.photo);
    res.json({
      id: p.id,
      status,
      message: status === 'pending' && p.status === 'rejected'
        ? 'Засвар хадгалагдаж, дахин шалгуулахаар илгээгдлээ.'
        : 'Хадгалагдлаа.',
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// Үнийн мэдээлэл — зөвхөн өөрийн газрын
// ---------------------------------------------------------------
function readPrice(body) {
  const f = {
    service_name: String(body.service_name ?? '').trim(),
    price: Number(body.price),
    source: 'Байгууллагаас',   // эх сурвалжийг автоматаар тэмдэглэнэ (итгэл үнэмшил)
  };
  if (!isText(f.service_name, 150)) return { error: 'Үйлчилгээний нэрийг оруулна уу.' };
  if (!Number.isInteger(f.price) || f.price < 0 || f.price > 100000000) return { error: 'Үнийг төгрөгөөр, бүхэл тоогоор оруулна уу.' };
  return { data: f };
}

router.post('/prices', async (req, res, next) => {
  try {
    const p = await myProvider(req.user.id);
    if (!p) return res.status(404).json({ error: 'Байгууллага бүртгээгүй байна.' });
    const { data, error } = readPrice(req.body);
    if (error) return res.status(400).json({ error });
    const r = await pool.query(
      'INSERT INTO price_items (provider_id, service_name, price, source) VALUES ($1,$2,$3,$4) RETURNING id',
      [p.id, data.service_name, data.price, data.source]
    );
    await pool.query('UPDATE service_providers SET updated_at = NOW() WHERE id = $1', [p.id]);
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.put('/prices/:id', async (req, res, next) => {
  try {
    const { data, error } = readPrice(req.body);
    if (error) return res.status(400).json({ error });
    // Зөвхөн өөрийн газрын үнийг (owner_id-аар шалгана)
    const r = await pool.query(
      `UPDATE price_items pi SET service_name = $3, price = $4, source = $5, updated_at = NOW()
       FROM service_providers sp
       WHERE pi.id = $1 AND sp.id = pi.provider_id AND sp.owner_id = $2
       RETURNING pi.id`,
      [Number(req.params.id) || 0, req.user.id, data.service_name, data.price, data.source]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Үнэ олдсонгүй.' });
    res.json({ id: r.rows[0].id });
  } catch (err) {
    next(err);
  }
});

router.delete('/prices/:id', async (req, res, next) => {
  try {
    const r = await pool.query(
      `DELETE FROM price_items pi USING service_providers sp
       WHERE pi.id = $1 AND sp.id = pi.provider_id AND sp.owner_id = $2
       RETURNING pi.id`,
      [Number(req.params.id) || 0, req.user.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Үнэ олдсонгүй.' });
    res.json({ message: 'Үнэ устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// POST /api/org/claims  { provider_id, registration_no, license_no, note }
// "Энэ миний байгууллага" — эзэнгүй, нийтлэгдсэн газрыг эзэмших хүсэлт
// ---------------------------------------------------------------
router.post('/claims', async (req, res, next) => {
  try {
    if (await myProvider(req.user.id)) return res.status(409).json({ error: 'Та аль хэдийн байгууллага эзэмшиж байна.' });

    const providerId = Number(req.body.provider_id);
    if (!Number.isInteger(providerId) || providerId <= 0) return res.status(400).json({ error: 'Газар буруу байна.' });
    const sp = await pool.query("SELECT id, owner_id, category FROM service_providers WHERE id = $1 AND status = 'approved'", [providerId]);
    if (!sp.rows[0]) return res.status(404).json({ error: 'Газар олдсонгүй.' });
    if (sp.rows[0].owner_id) return res.status(409).json({ error: 'Энэ газар аль хэдийн эзэнтэй байна.' });

    const reg = readRegistration(req.body, sp.rows[0].category);
    if (reg.error) return res.status(400).json({ error: reg.error });
    const note = String(req.body.note ?? '').trim() || null;
    if (note && note.length > 500) return res.status(400).json({ error: 'Тайлбар 500 тэмдэгтээс ихгүй.' });

    await pool.query(
      `INSERT INTO provider_claims (provider_id, user_id, registration_no, license_no, note)
       VALUES ($1, $2, $3, $4, $5)`,
      [providerId, req.user.id, reg.data.registration_no, reg.data.license_no, note]
    );
    res.status(201).json({ message: 'Хүсэлт илгээгдлээ. Админ шалгаж баталгаажуулсны дараа мэдээллээ шинэчлэх боломжтой болно.' });
  } catch (err) {
    // uq_claim_pending: нэг хүн нэг удаад нэг л хүлээгдэж буй хүсэлт
    if (err.code === '23505') return res.status(409).json({ error: 'Танд шийдвэрлэгдээгүй хүсэлт аль хэдийн байна.' });
    next(err);
  }
});

module.exports = router;
