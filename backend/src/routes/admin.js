// =====================================================================
// UC-08: Админ хэсэг. Бүх маршрут зөвхөн admin эрхтэй хэрэглэгчид.
//   - Хянах самбар (статистик)
//   - Зохисгүй зар, сэтгэгдлийн мэдээлэл хянах, нуух / сэргээх
//   - Хэрэглэгчийн бүртгэлийг идэвхгүй болгох / сэргээх
//   - Үйлчилгээний газар, үнийн мэдээлэл удирдах
//   - Зөвлөгөө, нийтлэл удирдах (зурагтай, нийтлэх огноо төлөвлөх)
//   - Вакцин, туулгын дүрэм удирдах (UC-08.8)
//   - Үйлдлийн түүх (audit log)
//
// Өөрчлөлт хийдэг үйлдэл бүрийг audit_logs хүснэгтэд бичнэ:
// хэн (admin_id), юу хийсэн (action код), аль бичлэг дээр (target_id).
// =====================================================================
const express = require('express');
const pool = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { upload, saveImage, deleteImage } = require('../utils/upload');
const { isText, isPhone } = require('../utils/validate');

const router = express.Router();
router.use(requireAuth, requireAdmin);

const CATEGORIES = ['clinic', 'grooming', 'boarding', 'shop'];
const TOPICS = ['care', 'vaccine', 'deworming', 'nutrition', 'training', 'safety'];
const PAGE_SIZE = 20;

// Үйлдлийн түүхэнд бичих. db нь pool эсвэл transaction-ий client байж болно.
// action: "listing.hide", "user.deactivate" гэх мэт код (frontend монгол нэр рүү хөрвүүлнэ)
function audit(db, adminId, action, targetId) {
  return db.query(
    'INSERT INTO audit_logs (admin_id, action, target_id) VALUES ($1, $2, $3)',
    [adminId, action, targetId || null]
  );
}

// Олон SQL-ийг нэг transaction-д ажиллуулах туслах функц.
// Аль нэг нь алдаа гарвал бүгдийг буцаана (ROLLBACK) — хагас хийгдсэн өөрчлөлт үлдэхгүй.
async function inTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// URL-ийн :id-г бүхэл тоо болгох. Буруу бол 0 (ямар ч мөртэй таарахгүй).
const toId = (v) => (Number.isInteger(Number(v)) ? Number(v) : 0);

// =====================================================================
// 1. Хянах самбар
// =====================================================================

// GET /api/admin/stats — Гол тоонууд
router.get('/stats', async (req, res, next) => {
  try {
    const r = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE role = 'user')::int                 AS users,
        (SELECT COUNT(*) FROM users WHERE NOT is_active)::int                 AS inactive_users,
        (SELECT COUNT(*) FROM users WHERE created_at > NOW() - INTERVAL '7 days')::int AS new_users_week,
        (SELECT COUNT(*) FROM pets)::int                                      AS pets,
        (SELECT COUNT(*) FROM listings WHERE status = 'active')::int          AS active_listings,
        (SELECT COUNT(*) FROM listings WHERE status = 'returned')::int        AS returned_listings,
        (SELECT COUNT(*) FROM listings WHERE status = 'hidden')::int          AS hidden_listings,
        (SELECT COUNT(*) FROM reports WHERE status = 'open')::int             AS open_reports,
        (SELECT COUNT(*) FROM service_providers)::int                         AS providers,
        (SELECT COUNT(*) FROM reviews WHERE status = 'visible')::int          AS reviews,
        (SELECT COUNT(*) FROM articles)::int                                  AS articles,
        (SELECT COUNT(*) FROM reminders WHERE channel = 'email' AND status = 'failed')::int AS failed_emails`);
    res.json(r.rows[0]);
  } catch (err) {
    next(err);
  }
});

// =====================================================================
// 2. Зохисгүй контентын мэдээлэл (UC-08, FR-43, FR-46)
// =====================================================================

// GET /api/admin/reports?status=open|closed — Мэдээллүүд + мэдээлсэн контентын товч
router.get('/reports', async (req, res, next) => {
  try {
    const status = req.query.status === 'closed' ? 'closed' : 'open';
    const r = await pool.query(
      `SELECT r.id, r.target_type, r.target_id, r.reason, r.status, r.created_at,
              u.name AS reporter_name,
              -- Ижил контентыг хэдэн хүн мэдээлснийг тоолно (олон бол илүү анхаарах)
              (SELECT COUNT(*)::int FROM reports r2
                WHERE r2.target_type = r.target_type AND r2.target_id = r.target_id) AS report_count,
              l.species AS l_species, l.color AS l_color, l.location AS l_location,
              l.description AS l_description, l.status AS l_status, lu.name AS l_author,
              rv.rating AS rv_rating, rv.comment AS rv_comment, rv.status AS rv_status,
              rvu.name AS rv_author, sp.id AS rv_provider_id, sp.name AS rv_provider
       FROM reports r
       JOIN users u ON u.id = r.reporter_id
       LEFT JOIN listings l   ON r.target_type = 'listing' AND l.id = r.target_id
       LEFT JOIN users lu     ON lu.id = l.user_id
       LEFT JOIN reviews rv   ON r.target_type = 'review'  AND rv.id = r.target_id
       LEFT JOIN users rvu    ON rvu.id = rv.user_id
       LEFT JOIN service_providers sp ON sp.id = rv.provider_id
       WHERE r.status = $1
       ORDER BY r.created_at DESC
       LIMIT 100`,
      [status]
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

// Контентыг нуух / сэргээх (зар эсвэл сэтгэгдэл). db нь transaction-ий client.
// Нуусан зарыг сэргээхэд 'active' болгоно (нуухаас өмнөх төлөв хадгалагдаагүй).
async function setHidden(db, type, id, hidden) {
  if (type === 'listing') {
    return db.query(
      `UPDATE listings SET status = $2 WHERE id = $1 AND (status = 'hidden') = $3 RETURNING id`,
      [id, hidden ? 'hidden' : 'active', !hidden]
    );
  }
  return db.query(
    `UPDATE reviews SET status = $2 WHERE id = $1 AND status <> $2 RETURNING id`,
    [id, hidden ? 'hidden' : 'visible']
  );
}

// PATCH /api/admin/reports/:id  { action: 'hide' | 'dismiss' }
//   hide    — мэдээлсэн контентыг нууж, түүнтэй холбоотой БҮХ нээлттэй мэдээллийг хаана
//   dismiss — зөрчилгүй гэж үзээд мэдээллүүдийг хаана (контент хэвээр)
router.patch('/reports/:id', async (req, res, next) => {
  try {
    const { action } = req.body;
    if (!['hide', 'dismiss'].includes(action)) return res.status(400).json({ error: 'Үйлдэл буруу.' });

    const result = await inTransaction(async (db) => {
      const r = await db.query("SELECT * FROM reports WHERE id = $1 AND status = 'open'", [toId(req.params.id)]);
      const report = r.rows[0];
      if (!report) return { status: 404, error: 'Нээлттэй мэдээлэл олдсонгүй.' };

      if (action === 'hide') {
        await setHidden(db, report.target_type, report.target_id, true);
        await audit(db, req.user.id, `${report.target_type}.hide`, report.target_id);
      }
      const closed = await db.query(
        `UPDATE reports SET status = 'closed'
         WHERE target_type = $1 AND target_id = $2 AND status = 'open'`,
        [report.target_type, report.target_id]
      );
      await audit(db, req.user.id, `report.${action}`, report.id);
      return { closed: closed.rowCount };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });
    res.json({ message: action === 'hide' ? 'Контентыг нууж, мэдээллийг хаалаа.' : 'Мэдээллийг хаалаа.', ...result });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/hidden — Нуусан зар, сэтгэгдлүүд (сэргээх боломжтой)
router.get('/hidden', async (req, res, next) => {
  try {
    const listings = await pool.query(
      `SELECT l.id, l.species, l.color, l.location, l.created_at, u.name AS author
       FROM listings l JOIN users u ON u.id = l.user_id
       WHERE l.status = 'hidden' ORDER BY l.created_at DESC LIMIT 100`
    );
    const reviews = await pool.query(
      `SELECT rv.id, rv.rating, rv.comment, rv.created_at, u.name AS author, sp.id AS provider_id, sp.name AS provider
       FROM reviews rv JOIN users u ON u.id = rv.user_id JOIN service_providers sp ON sp.id = rv.provider_id
       WHERE rv.status = 'hidden' ORDER BY rv.created_at DESC LIMIT 100`
    );
    res.json({ listings: listings.rows, reviews: reviews.rows });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/content/:type/:id  { hidden: true|false } — Шууд нуух / сэргээх
router.patch('/content/:type/:id', async (req, res, next) => {
  try {
    const type = req.params.type;
    if (!['listing', 'review'].includes(type)) return res.status(404).json({ error: 'Төрөл буруу.' });
    const hidden = req.body.hidden === true;
    const id = toId(req.params.id);

    const changed = await inTransaction(async (db) => {
      const r = await setHidden(db, type, id, hidden);
      if (r.rowCount) await audit(db, req.user.id, `${type}.${hidden ? 'hide' : 'restore'}`, id);
      return r.rowCount;
    });
    if (!changed) return res.status(404).json({ error: 'Олдсонгүй эсвэл аль хэдийн ийм төлөвтэй байна.' });
    res.json({ message: hidden ? 'Нуулаа.' : 'Сэргээлээ.' });
  } catch (err) {
    next(err);
  }
});

// =====================================================================
// 3. Хэрэглэгч
// =====================================================================

// GET /api/admin/users?q=&status=active|inactive&page= — Хэрэглэгчийн жагсаалт
router.get('/users', async (req, res, next) => {
  try {
    const where = [];
    const params = [];
    const q = String(req.query.q || '').trim();
    if (q) {
      params.push('%' + q + '%');
      where.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR u.phone ILIKE $${params.length})`);
    }
    if (req.query.status === 'active') where.push('u.is_active');
    if (req.query.status === 'inactive') where.push('NOT u.is_active');
    const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);

    const total = await pool.query(`SELECT COUNT(*)::int AS n FROM users u ${whereSql}`, params);
    const r = await pool.query(
      `SELECT u.id, u.name, u.email, u.phone, u.role, u.is_active, u.consent_given, u.created_at,
              (SELECT COUNT(*)::int FROM listings WHERE user_id = u.id) AS listing_count,
              (SELECT COUNT(*)::int FROM pets WHERE owner_id = u.id)    AS pet_count,
              (SELECT COUNT(*)::int FROM reviews WHERE user_id = u.id)  AS review_count,
              -- Энэ хэрэглэгчийн контентын талаар хэдэн мэдээлэл ирснийг
              (SELECT COUNT(*)::int FROM reports rp
                 LEFT JOIN listings l ON rp.target_type = 'listing' AND l.id = rp.target_id
                 LEFT JOIN reviews rv ON rp.target_type = 'review' AND rv.id = rp.target_id
               WHERE l.user_id = u.id OR rv.user_id = u.id) AS reported_count
       FROM users u ${whereSql}
       ORDER BY u.created_at DESC
       LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
      params
    );
    res.json({ items: r.rows, page, pages: Math.max(1, Math.ceil(total.rows[0].n / PAGE_SIZE)) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/users/:id  { is_active: true|false } — Бүртгэлийг идэвхгүй болгох / сэргээх.
// Идэвхгүй хэрэглэгч нэвтэрч чадахгүй, одоо байгаа токен нь ч шууд хүчингүй болно (requireAuth).
// Түүний зарууд жагсаалтад харагдахаа болихгүй тул шаардлагатай бол тусад нь нууна.
router.patch('/users/:id', async (req, res, next) => {
  try {
    const id = toId(req.params.id);
    const active = req.body.is_active === true;
    if (id === req.user.id) return res.status(400).json({ error: 'Өөрийн бүртгэлийг өөрчлөх боломжгүй.' });

    const u = await pool.query('SELECT role FROM users WHERE id = $1', [id]);
    if (!u.rows[0]) return res.status(404).json({ error: 'Хэрэглэгч олдсонгүй.' });
    if (u.rows[0].role === 'admin') return res.status(403).json({ error: 'Админ бүртгэлийг энд өөрчлөх боломжгүй.' });

    await inTransaction(async (db) => {
      // Сэргээхэд нууц үг буруу оруулсны түгжээг мөн арилгана
      await db.query(
        `UPDATE users SET is_active = $2,
           failed_attempts = CASE WHEN $2 THEN 0 ELSE failed_attempts END,
           locked_until    = CASE WHEN $2 THEN NULL ELSE locked_until END
         WHERE id = $1`,
        [id, active]
      );
      await audit(db, req.user.id, active ? 'user.activate' : 'user.deactivate', id);
    });
    res.json({ is_active: active });
  } catch (err) {
    next(err);
  }
});

// =====================================================================
// 4. Үйлчилгээний газар, үнэ (UC-02-ын өгөгдөл)
// =====================================================================

function readProviderForm(body) {
  const f = {
    name: String(body.name || '').trim(),
    category: body.category,
    address: String(body.address || '').trim(),
    phone: String(body.phone || '').trim() || null,
    work_hours: String(body.work_hours || '').trim() || null,
    lat: Number(body.lat),
    lng: Number(body.lng),
  };
  if (!isText(f.name, 150)) return { error: 'Нэрийг оруулна уу (150 тэмдэгт хүртэл).' };
  if (!CATEGORIES.includes(f.category)) return { error: 'Ангиллыг сонгоно уу.' };
  if (!isText(f.address, 255)) return { error: 'Хаягийг оруулна уу.' };
  if (f.phone && !isPhone(f.phone)) return { error: 'Утасны дугаар буруу байна.' };
  if (f.work_hours && f.work_hours.length > 100) return { error: 'Цагийн хуваарь 100 тэмдэгтээс ихгүй.' };
  if (body.lat === '' || body.lng === '' || body.lat == null || body.lng == null ||
      !Number.isFinite(f.lat) || !Number.isFinite(f.lng) ||
      Math.abs(f.lat) > 90 || Math.abs(f.lng) > 180) {
    return { error: 'Газрын зураг дээр байршлыг тэмдэглэнэ үү.' };
  }
  return { data: f };
}

// GET /api/admin/providers/:id — Засах маягтад (үнийн жагсаалттай)
router.get('/providers/:id', async (req, res, next) => {
  try {
    const id = toId(req.params.id);
    const r = await pool.query('SELECT * FROM service_providers WHERE id = $1', [id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Газар олдсонгүй.' });
    const prices = await pool.query('SELECT * FROM price_items WHERE provider_id = $1 ORDER BY service_name', [id]);
    res.json({ ...r.rows[0], lat: Number(r.rows[0].lat), lng: Number(r.rows[0].lng), prices: prices.rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/providers — Газар нэмэх
router.post('/providers', async (req, res, next) => {
  try {
    const { data, error } = readProviderForm(req.body);
    if (error) return res.status(400).json({ error });
    const id = await inTransaction(async (db) => {
      const r = await db.query(
        `INSERT INTO service_providers (name, category, address, phone, work_hours, lat, lng)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [data.name, data.category, data.address, data.phone, data.work_hours, data.lat, data.lng]
      );
      await audit(db, req.user.id, 'provider.create', r.rows[0].id);
      return r.rows[0].id;
    });
    res.status(201).json({ id });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/providers/:id — Газар засах
router.put('/providers/:id', async (req, res, next) => {
  try {
    const { data, error } = readProviderForm(req.body);
    if (error) return res.status(400).json({ error });
    const id = toId(req.params.id);
    const ok = await inTransaction(async (db) => {
      const r = await db.query(
        `UPDATE service_providers SET name=$2, category=$3, address=$4, phone=$5, work_hours=$6,
           lat=$7, lng=$8, updated_at = NOW()
         WHERE id = $1`,
        [id, data.name, data.category, data.address, data.phone, data.work_hours, data.lat, data.lng]
      );
      if (r.rowCount) await audit(db, req.user.id, 'provider.update', id);
      return r.rowCount;
    });
    if (!ok) return res.status(404).json({ error: 'Газар олдсонгүй.' });
    res.json({ id });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/providers/:id — Газар устгах (үнэ, сэтгэгдэл нь хамт устна — CASCADE)
router.delete('/providers/:id', async (req, res, next) => {
  try {
    const id = toId(req.params.id);
    const ok = await inTransaction(async (db) => {
      const r = await db.query('DELETE FROM service_providers WHERE id = $1', [id]);
      if (r.rowCount) await audit(db, req.user.id, 'provider.delete', id);
      return r.rowCount;
    });
    if (!ok) return res.status(404).json({ error: 'Газар олдсонгүй.' });
    res.json({ message: 'Газар устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

function readPriceForm(body) {
  const f = {
    service_name: String(body.service_name || '').trim(),
    price: Number(body.price),
    source: String(body.source || '').trim() || null,
  };
  if (!isText(f.service_name, 150)) return { error: 'Үйлчилгээний нэрийг оруулна уу.' };
  if (!Number.isInteger(f.price) || f.price < 0 || f.price > 100000000) return { error: 'Үнийг төгрөгөөр, бүхэл тоогоор оруулна уу.' };
  if (f.source && f.source.length > 255) return { error: 'Эх сурвалж 255 тэмдэгтээс ихгүй.' };
  return { data: f };
}

// POST /api/admin/providers/:id/prices — Үнэ нэмэх
router.post('/providers/:id/prices', async (req, res, next) => {
  try {
    const { data, error } = readPriceForm(req.body);
    if (error) return res.status(400).json({ error });
    const providerId = toId(req.params.id);
    const p = await pool.query('SELECT id FROM service_providers WHERE id = $1', [providerId]);
    if (!p.rows[0]) return res.status(404).json({ error: 'Газар олдсонгүй.' });

    const id = await inTransaction(async (db) => {
      const r = await db.query(
        'INSERT INTO price_items (provider_id, service_name, price, source) VALUES ($1,$2,$3,$4) RETURNING id',
        [providerId, data.service_name, data.price, data.source]
      );
      // Үнэ өөрчлөгдвөл газрын "шинэчилсэн огноо" ч шинэчлэгдэнэ
      await db.query('UPDATE service_providers SET updated_at = NOW() WHERE id = $1', [providerId]);
      await audit(db, req.user.id, 'price.create', r.rows[0].id);
      return r.rows[0].id;
    });
    res.status(201).json({ id });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/prices/:id — Үнэ засах
router.put('/prices/:id', async (req, res, next) => {
  try {
    const { data, error } = readPriceForm(req.body);
    if (error) return res.status(400).json({ error });
    const id = toId(req.params.id);
    const ok = await inTransaction(async (db) => {
      const r = await db.query(
        `UPDATE price_items SET service_name=$2, price=$3, source=$4, updated_at = NOW()
         WHERE id = $1 RETURNING provider_id`,
        [id, data.service_name, data.price, data.source]
      );
      if (!r.rowCount) return 0;
      await db.query('UPDATE service_providers SET updated_at = NOW() WHERE id = $1', [r.rows[0].provider_id]);
      await audit(db, req.user.id, 'price.update', id);
      return 1;
    });
    if (!ok) return res.status(404).json({ error: 'Үнэ олдсонгүй.' });
    res.json({ id });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/prices/:id — Үнэ устгах
router.delete('/prices/:id', async (req, res, next) => {
  try {
    const id = toId(req.params.id);
    const ok = await inTransaction(async (db) => {
      const r = await db.query('DELETE FROM price_items WHERE id = $1', [id]);
      if (r.rowCount) await audit(db, req.user.id, 'price.delete', id);
      return r.rowCount;
    });
    if (!ok) return res.status(404).json({ error: 'Үнэ олдсонгүй.' });
    res.json({ message: 'Үнэ устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

// =====================================================================
// 5. Зөвлөгөө, нийтлэл (UC-03-ын өгөгдөл)
// =====================================================================

// published_at нь цагийн бүсгүй (TIMESTAMP) тул өгөгдлийн сангийн цагийн бүсээр
// хадгалагдана. Хөтөчтэй UTC-ээр ("...Z") харилцаж, хөрвүүлэлтийг SQL-д хийнэ —
// ингэснээр сервер, өгөгдлийн сан, хэрэглэгч өөр өөр цагийн бүсэд байсан ч зөрөхгүй.
const PUBLISHED_ISO = `to_char((published_at AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE 'UTC',
                               'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS published_at`;

function readArticleForm(body) {
  const f = {
    title: String(body.title || '').trim(),
    topic: body.topic,
    content: String(body.content || '').trim(),
    published_at: body.published_at ? new Date(body.published_at) : new Date(),
  };
  if (!isText(f.title, 200)) return { error: 'Гарчгийг оруулна уу (200 тэмдэгт хүртэл).' };
  if (!TOPICS.includes(f.topic)) return { error: 'Сэдвийг сонгоно уу.' };
  if (f.content.length < 20 || f.content.length > 20000) return { error: 'Агуулга 20-20000 тэмдэгт байна.' };
  if (isNaN(f.published_at)) return { error: 'Нийтлэх огноо буруу байна.' };
  f.published_at = f.published_at.toISOString();
  return { data: f };
}

// GET /api/admin/articles — Бүх нийтлэл (төлөвлөсөн, ирээдүйн огноотойг оруулаад)
router.get('/articles', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT id, title, topic, photo, ${PUBLISHED_ISO}, (articles.published_at > NOW()) AS scheduled
       FROM articles ORDER BY articles.published_at DESC, id DESC`
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/articles/:id — Засах маягтад
router.get('/articles/:id', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT id, title, topic, content, photo, ${PUBLISHED_ISO} FROM articles WHERE id = $1`,
      [toId(req.params.id)]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });
    res.json(r.rows[0]);
  } catch (err) {
    next(err);
  }
});

// UTC ISO огноог өгөгдлийн сангийн цагийн бүсийн TIMESTAMP болгох SQL хэсэг
const PUBLISHED_PARAM = (n) => `($${n}::timestamptz AT TIME ZONE current_setting('TimeZone'))`;

// POST /api/admin/articles — Нийтлэл нэмэх (multipart: талбарууд + photo)
router.post('/articles', upload.single('photo'), async (req, res, next) => {
  try {
    const { data, error } = readArticleForm(req.body);
    if (error) return res.status(400).json({ error });
    const photo = await saveImage(req.file);
    const id = await inTransaction(async (db) => {
      const r = await db.query(
        `INSERT INTO articles (title, topic, content, photo, published_at)
         VALUES ($1, $2, $3, $4, ${PUBLISHED_PARAM(5)}) RETURNING id`,
        [data.title, data.topic, data.content, photo, data.published_at]
      );
      await audit(db, req.user.id, 'article.create', r.rows[0].id);
      return r.rows[0].id;
    });
    res.status(201).json({ id });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/articles/:id — Нийтлэл засах. remove_photo=1 бол зургийг авна.
router.put('/articles/:id', upload.single('photo'), async (req, res, next) => {
  try {
    const { data, error } = readArticleForm(req.body);
    if (error) return res.status(400).json({ error });
    const id = toId(req.params.id);
    const cur = await pool.query('SELECT photo FROM articles WHERE id = $1', [id]);
    if (!cur.rows[0]) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });

    let photo = cur.rows[0].photo;
    if (req.file) photo = await saveImage(req.file);
    else if (req.body.remove_photo === '1') photo = null;

    await inTransaction(async (db) => {
      await db.query(
        `UPDATE articles SET title=$2, topic=$3, content=$4, photo=$5, published_at=${PUBLISHED_PARAM(6)}
         WHERE id = $1`,
        [id, data.title, data.topic, data.content, photo, data.published_at]
      );
      await audit(db, req.user.id, 'article.update', id);
    });
    // Хуучин зургийг зөвхөн өгөгдлийн сан амжилттай шинэчлэгдсэний дараа устгана
    if (photo !== cur.rows[0].photo) deleteImage(cur.rows[0].photo);
    res.json({ id });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/articles/:id — Нийтлэл устгах
router.delete('/articles/:id', async (req, res, next) => {
  try {
    const id = toId(req.params.id);
    const photo = await inTransaction(async (db) => {
      const r = await db.query('DELETE FROM articles WHERE id = $1 RETURNING photo', [id]);
      if (!r.rowCount) return undefined;
      await audit(db, req.user.id, 'article.delete', id);
      return r.rows[0].photo;
    });
    if (photo === undefined) return res.status(404).json({ error: 'Нийтлэл олдсонгүй.' });
    deleteImage(photo);
    res.json({ message: 'Нийтлэл устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

// =====================================================================
// 6. Вакцин, туулгын дүрэм (UC-08.8)
// Дүрмийн давтамжийг өөрчлөхөд ӨМНӨ бүртгэгдсэн бичлэгийн дараагийн хугацаа
// өөрчлөгдөхгүй — зөвхөн шинээр нэмэх бүртгэлд үйлчилнэ.
// =====================================================================

function readRuleForm(body) {
  const f = { type: body.type, name: String(body.name || '').trim(), interval_days: Number(body.interval_days) };
  if (!['vaccine', 'deworming'].includes(f.type)) return { error: 'Төрлийг сонгоно уу.' };
  if (!isText(f.name, 100)) return { error: 'Нэрийг оруулна уу.' };
  if (!Number.isInteger(f.interval_days) || f.interval_days < 1 || f.interval_days > 3650) {
    return { error: 'Давтамж 1-3650 хоногийн хооронд бүхэл тоо байна.' };
  }
  return { data: f };
}

// GET /api/admin/vaccine-rules — Дүрэм бүр хэдэн бүртгэлд ашиглагдсантай
router.get('/vaccine-rules', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT vr.*, (SELECT COUNT(*)::int FROM health_records WHERE rule_id = vr.id) AS usage_count
       FROM vaccine_rules vr ORDER BY vr.type DESC, vr.name`
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

router.post('/vaccine-rules', async (req, res, next) => {
  try {
    const { data, error } = readRuleForm(req.body);
    if (error) return res.status(400).json({ error });
    const id = await inTransaction(async (db) => {
      const r = await db.query(
        'INSERT INTO vaccine_rules (type, name, interval_days) VALUES ($1,$2,$3) RETURNING id',
        [data.type, data.name, data.interval_days]
      );
      await audit(db, req.user.id, 'rule.create', r.rows[0].id);
      return r.rows[0].id;
    });
    res.status(201).json({ id });
  } catch (err) {
    next(err);
  }
});

router.put('/vaccine-rules/:id', async (req, res, next) => {
  try {
    const { data, error } = readRuleForm(req.body);
    if (error) return res.status(400).json({ error });
    const id = toId(req.params.id);
    const ok = await inTransaction(async (db) => {
      const r = await db.query(
        'UPDATE vaccine_rules SET type=$2, name=$3, interval_days=$4 WHERE id = $1',
        [id, data.type, data.name, data.interval_days]
      );
      if (r.rowCount) await audit(db, req.user.id, 'rule.update', id);
      return r.rowCount;
    });
    if (!ok) return res.status(404).json({ error: 'Дүрэм олдсонгүй.' });
    res.json({ id });
  } catch (err) {
    next(err);
  }
});

// Устгахад өмнөх бүртгэлүүд хэвээр үлдэнэ (rule_id нь NULL болно — ON DELETE SET NULL)
router.delete('/vaccine-rules/:id', async (req, res, next) => {
  try {
    const id = toId(req.params.id);
    const ok = await inTransaction(async (db) => {
      const r = await db.query('DELETE FROM vaccine_rules WHERE id = $1', [id]);
      if (r.rowCount) await audit(db, req.user.id, 'rule.delete', id);
      return r.rowCount;
    });
    if (!ok) return res.status(404).json({ error: 'Дүрэм олдсонгүй.' });
    res.json({ message: 'Дүрэм устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

// =====================================================================
// 7. Үйлдлийн түүх
// =====================================================================

// GET /api/admin/audit?page= — Сүүлийн үйлдлүүд (шинэ нь эхэнд)
router.get('/audit', async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const total = await pool.query('SELECT COUNT(*)::int AS n FROM audit_logs');
    const r = await pool.query(
      `SELECT a.id, a.action, a.target_id, a.created_at, u.name AS admin_name
       FROM audit_logs a JOIN users u ON u.id = a.admin_id
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`
    );
    res.json({ items: r.rows, page, pages: Math.max(1, Math.ceil(total.rows[0].n / PAGE_SIZE)) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
