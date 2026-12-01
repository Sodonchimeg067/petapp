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
// GET /api/org/match — "Танай байгууллага аль хэдийн PetApp-д байна уу?"
// Бүртгэлийн нэр, утастай таарах ЭЗЭНГҮЙ (админы оруулсан) газрыг олно.
//   - Утас таарвал хамгийн итгэлтэй
//   - Нэрийн онцлог үг (мал, эмнэлэг, ХХК гэх мэт ерөнхий үгийг алгасна) таарвал
// Газрын тоо цөөн (хэдэн зуу) тул энгийн байдлаар JS-ээр харьцуулна.
// ---------------------------------------------------------------
const GENERIC_WORDS = new Set([
  'мал', 'эмнэлэг', 'эмнэлгийн', 'клиник', 'салон', 'дэлгүүр', 'өдөр', 'өнжүүлэх', 'төв',
  'ххк', 'хк', 'ххн', 'нөхөрлөл', 'гоо', 'сайхан', 'тэжээвэр', 'амьтны', 'амьтан', 'зочид', 'буудал', 'pet', 'llc',
]);
// Нэрийг жижиг үсэг болгоод онцлог үгсийг ялгана ("Сарвуу мал эмнэлэг ХХК" → ["сарвуу"])
function distinctWords(name) {
  return String(name || '').toLowerCase().split(/[^0-9a-zа-яөүё]+/i)
    .filter((w) => w.length >= 3 && !GENERIC_WORDS.has(w));
}
const digitsOnly = (s) => String(s || '').replace(/\D/g, '');

router.get('/match', async (req, res, next) => {
  try {
    const u = (await pool.query('SELECT name, phone, org_category FROM users WHERE id = $1', [req.user.id])).rows[0];
    const myWords = distinctWords(u.name);
    const myPhone = digitsOnly(u.phone);

    const r = await pool.query(
      `SELECT id, name, address, phone, category FROM service_providers
       WHERE status = 'approved' AND owner_id IS NULL`
    );
    const matches = r.rows
      .map((p) => {
        const phoneMatch = myPhone.length >= 6 && digitsOnly(p.phone) === myPhone;
        const words = distinctWords(p.name).filter((w) => myWords.includes(w));
        const score = (phoneMatch ? 10 : 0) + words.length * 3 + (p.category === u.org_category ? 1 : 0);
        return { ...p, score, phone_match: phoneMatch };
      })
      // Утас эсвэл дор хаяж нэг онцлог үг таарсан нь л
      .filter((p) => p.phone_match || p.score >= 3)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ score, ...p }) => p);
    res.json(matches);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// POST /api/org/provider — Шинэ газар бүртгэх (multipart: талбарууд + photo)
//   prices — тохиргооны үеийн үнүүд, JSON текст: [{service_name, price}, ...]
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

    // Тохиргооны "Үйлчилгээ, үнэ" алхмын үнүүд (multipart тул JSON текстээр ирнэ).
    // Бүгдийг эхлээд шалгана — нэг нь буруу бол юу ч хадгалахгүй.
    let prices = [];
    try {
      prices = req.body.prices ? JSON.parse(req.body.prices) : [];
    } catch (e) {
      return res.status(400).json({ error: 'Үнийн жагсаалт буруу хэлбэртэй байна.' });
    }
    if (!Array.isArray(prices) || prices.length > 50) return res.status(400).json({ error: 'Үнийн жагсаалт буруу байна.' });
    const priceRows = [];
    for (const item of prices) {
      const pr = readPrice(item);
      if (pr.error) return res.status(400).json({ error: `"${String(item.service_name || '').slice(0, 40)}": ${pr.error}` });
      priceRows.push(pr.data);
    }

    const photo = await saveImage(req.file);

    // Газар ба үнийг нэг transaction-д хадгална
    const client = await pool.connect();
    let id;
    try {
      await client.query('BEGIN');
      const r = await client.query(
        `INSERT INTO service_providers
           (name, category, address, phone, work_hours, description, lat, lng,
            registration_no, license_no, photo, owner_id, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending') RETURNING id`,
        [data.name, data.category, data.address, data.phone, data.work_hours, data.description,
         data.lat, data.lng, data.registration_no, data.license_no, photo, req.user.id]
      );
      id = r.rows[0].id;
      for (const p of priceRows) {
        await client.query(
          'INSERT INTO price_items (provider_id, service_name, price, source) VALUES ($1,$2,$3,$4)',
          [id, p.service_name, p.price, p.source]
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      deleteImage(photo);
      throw e;
    } finally {
      client.release();
    }
    res.status(201).json({ id, message: 'Бүртгэл илгээгдлээ. Админ шалгаж баталгаажуулсны дараа нийтэд харагдана.' });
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

// ---------------------------------------------------------------
// Ажилтны "Мэргэжилтэн болох" хүсэлт — баталгаажсан эмнэлэг
// "манай ажилтан мөн" гэж батална (админ шийдвэр гаргахад тусална)
// ---------------------------------------------------------------

// Энэ хэрэглэгчийн баталгаажсан, нийтлэгдсэн мал эмнэлэг (эсвэл null)
async function myVerifiedClinic(userId) {
  const r = await pool.query(
    `SELECT id FROM service_providers
     WHERE owner_id = $1 AND status = 'approved' AND verified_at IS NOT NULL AND category = 'clinic'`,
    [userId]
  );
  return r.rows[0];
}

// GET /api/org/expert-requests — Манай эмнэлгийг ажлын газраа гэж заасан хүлээгдэж буй хүсэлтүүд
router.get('/expert-requests', async (req, res, next) => {
  try {
    const clinic = await myVerifiedClinic(req.user.id);
    if (!clinic) return res.json([]);
    const r = await pool.query(
      `SELECT er.id, er.license_no, er.created_at, er.endorsed_at, u.name AS user_name
       FROM expert_requests er JOIN users u ON u.id = er.user_id
       WHERE er.provider_id = $1 AND er.status = 'pending'
       ORDER BY er.created_at`,
      [clinic.id]
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/org/expert-requests/:id/endorse — "Манай ажилтан мөн"
router.post('/expert-requests/:id/endorse', async (req, res, next) => {
  try {
    const clinic = await myVerifiedClinic(req.user.id);
    if (!clinic) return res.status(403).json({ error: 'Зөвхөн баталгаажсан мал эмнэлэг ажилтнаа батлах боломжтой.' });
    const r = await pool.query(
      `UPDATE expert_requests SET endorsed_at = COALESCE(endorsed_at, NOW())
       WHERE id = $1 AND provider_id = $2 AND status = 'pending' RETURNING id`,
      [Number(req.params.id) || 0, clinic.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Хүсэлт олдсонгүй.' });
    res.json({ message: 'Баталлаа. Админ шийдвэр гаргахдаа үүнийг харна.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
