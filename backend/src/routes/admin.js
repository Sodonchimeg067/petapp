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
const { upload, saveImage, deleteImage, privateFilePath } = require('../utils/upload');
const { isText } = require('../utils/validate');
const { readProviderForm } = require('../utils/providerForm');
const { sendEmail } = require('../utils/mailer');

const router = express.Router();
router.use(requireAuth, requireAdmin);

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
        (SELECT COUNT(*) FROM users WHERE role = 'org')::int                  AS org_users,
        (SELECT COUNT(*) FROM users WHERE NOT is_active)::int                 AS inactive_users,
        (SELECT COUNT(*) FROM users WHERE created_at > NOW() - INTERVAL '7 days')::int AS new_users_week,
        (SELECT COUNT(*) FROM pets)::int                                      AS pets,
        (SELECT COUNT(*) FROM listings WHERE status = 'active')::int          AS active_listings,
        (SELECT COUNT(*) FROM listings WHERE status = 'returned')::int        AS returned_listings,
        (SELECT COUNT(*) FROM listings WHERE status = 'hidden')::int          AS hidden_listings,
        (SELECT COUNT(*) FROM reports WHERE status = 'open')::int             AS open_reports,
        (SELECT COUNT(*) FROM service_providers WHERE status = 'approved')::int AS providers,
        ((SELECT COUNT(*) FROM service_providers WHERE status = 'pending')
          + (SELECT COUNT(*) FROM provider_claims WHERE status = 'pending'))::int AS pending_orgs,
        (SELECT COUNT(*) FROM reviews WHERE status = 'visible')::int          AS reviews,
        (SELECT COUNT(*) FROM articles WHERE status = 'published')::int      AS articles,
        (SELECT COUNT(*) FROM articles WHERE status = 'pending')::int        AS pending_articles,
        (SELECT COUNT(*) FROM expert_requests WHERE status = 'pending')::int AS pending_experts,
        (SELECT COUNT(*) FROM users WHERE role = 'expert')::int              AS experts,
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

// GET /api/admin/providers — Бүх газар (хүлээгдэж буй, татгалзсаныг оруулаад), эзэнтэй
router.get('/providers', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT sp.id, sp.name, sp.category, sp.address, sp.status, sp.updated_at, sp.verified_at,
              sp.view_count, u.name AS owner_name, u.email AS owner_email,
              (SELECT ROUND(AVG(rating)::numeric, 1)::float8 FROM reviews WHERE provider_id = sp.id AND status = 'visible') AS avg_rating,
              (SELECT COUNT(*)::int FROM reviews WHERE provider_id = sp.id AND status = 'visible') AS review_count
       FROM service_providers sp LEFT JOIN users u ON u.id = sp.owner_id
       ORDER BY (sp.status = 'pending') DESC, sp.name`
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// Байгууллагын хүсэлт: шинэ бүртгэл болон "Энэ миний байгууллага"
// Админ улсын бүртгэлийн дугаар, тусгай зөвшөөрлийг шалгаад шийднэ.
// ---------------------------------------------------------------

// Хүсэлт гаргагчид шийдвэрийг имэйлээр мэдэгдэх (амжилтгүй бол логт л бичнэ)
function notifyOrg(email, name, approved, subjectName, reason) {
  const text = approved
    ? `Сайн байна уу, ${name}!\n\n"${subjectName}" — таны байгууллагын хүсэлтийг админ баталгаажууллаа. ` +
      'Одоо PetApp дээр нийтэд "✔ Баталгаажсан" тэмдэгтэй харагдана. Мэдээлэл, үнээ "Миний байгууллага" хэсгээс шинэчлэх боломжтой.'
    : `Сайн байна уу, ${name}!\n\n"${subjectName}" — таны байгууллагын хүсэлтийг админ зөвшөөрсөнгүй.\n` +
      `Шалтгаан: ${reason}\n\nМэдээллээ засаад дахин илгээх боломжтой.`;
  sendEmail(email, `PetApp — байгууллагын хүсэлт ${approved ? 'баталгаажлаа' : 'татгалзсан'}`, text,
    { button: { text: 'Миний байгууллага', url: `${process.env.APP_URL}/org.html` } })
    .catch((err) => console.error('Байгууллагын шийдвэрийн имэйл илгээж чадсангүй:', err.message));
}

// Татгалзах шалтгааныг шалгах
function readDecision(body) {
  const action = body.action;
  const reason = String(body.reason ?? '').trim();
  if (!['approve', 'reject'].includes(action)) return { error: 'Үйлдэл буруу.' };
  if (action === 'reject' && (reason.length < 3 || reason.length > 255)) {
    return { error: 'Татгалзах шалтгаанаа бичнэ үү (3-255 тэмдэгт).' };
  }
  return { action, reason };
}

// GET /api/admin/org-requests — Шийдвэрлэх хүсэлтүүд
router.get('/org-requests', async (req, res, next) => {
  try {
    const providers = await pool.query(
      `SELECT sp.id, sp.name, sp.category, sp.address, sp.phone, sp.work_hours, sp.description, sp.photo,
              sp.registration_no, sp.license_no, sp.created_at, sp.updated_at,
              u.name AS owner_name, u.email AS owner_email, u.phone AS owner_phone, u.contact_name
       FROM service_providers sp JOIN users u ON u.id = sp.owner_id
       WHERE sp.status = 'pending'
       ORDER BY sp.updated_at`
    );
    const claims = await pool.query(
      `SELECT c.id, c.registration_no, c.license_no, c.note, c.created_at,
              sp.id AS provider_id, sp.name AS provider_name, sp.address, sp.phone AS provider_phone,
              u.name AS user_name, u.email AS user_email, u.phone AS user_phone, u.contact_name,
              u.org_category, sp.category AS provider_category
       FROM provider_claims c
       JOIN service_providers sp ON sp.id = c.provider_id
       JOIN users u ON u.id = c.user_id
       WHERE c.status = 'pending'
       ORDER BY c.created_at`
    );
    res.json({ providers: providers.rows, claims: claims.rows });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/providers/:id/review  { action: approve|reject, reason }
// Байгууллагын өөрөө бүртгүүлсэн газрыг нийтлэх эсвэл татгалзах
router.patch('/providers/:id/review', async (req, res, next) => {
  try {
    const d = readDecision(req.body);
    if (d.error) return res.status(400).json({ error: d.error });
    const id = toId(req.params.id);

    const result = await inTransaction(async (db) => {
      const r = await db.query(
        `UPDATE service_providers SET
           status = $2::varchar,
           verified_at = CASE WHEN $2::varchar = 'approved' THEN NOW() ELSE verified_at END,
           review_note = $3
         WHERE id = $1 AND status = 'pending' AND owner_id IS NOT NULL
         RETURNING name, owner_id`,
        [id, d.action === 'approve' ? 'approved' : 'rejected', d.action === 'reject' ? d.reason : null]
      );
      if (!r.rows[0]) return null;
      await audit(db, req.user.id, `provider.${d.action}`, id);
      const u = await db.query('SELECT name, email FROM users WHERE id = $1', [r.rows[0].owner_id]);
      return { provider: r.rows[0], owner: u.rows[0] };
    });
    if (!result) return res.status(404).json({ error: 'Хүлээгдэж буй бүртгэл олдсонгүй.' });

    notifyOrg(result.owner.email, result.owner.name, d.action === 'approve', result.provider.name, d.reason);
    res.json({ message: d.action === 'approve' ? 'Нийтэллээ.' : 'Татгалзлаа.' });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/claims/:id  { action: approve|reject, reason }
// "Энэ миний байгууллага" хүсэлт: зөвшөөрвөл газрыг тэр хэрэглэгчид шилжүүлж баталгаажуулна
router.patch('/claims/:id', async (req, res, next) => {
  try {
    const d = readDecision(req.body);
    if (d.error) return res.status(400).json({ error: d.error });
    const id = toId(req.params.id);

    const result = await inTransaction(async (db) => {
      // FOR UPDATE: зэрэг хоёр админ шийдвэрлэхээс сэргийлж мөрийг түгжинэ
      const c = await db.query("SELECT * FROM provider_claims WHERE id = $1 AND status = 'pending' FOR UPDATE", [id]);
      const claim = c.rows[0];
      if (!claim) return { status: 404, error: 'Хүлээгдэж буй хүсэлт олдсонгүй.' };
      const sp = await db.query('SELECT id, name, owner_id FROM service_providers WHERE id = $1 FOR UPDATE', [claim.provider_id]);

      if (d.action === 'approve') {
        if (sp.rows[0].owner_id) return { status: 409, error: 'Энэ газар аль хэдийн эзэнтэй болсон байна.' };
        const owns = await db.query('SELECT 1 FROM service_providers WHERE owner_id = $1', [claim.user_id]);
        if (owns.rows[0]) return { status: 409, error: 'Хүсэлт гаргагч өөр газар эзэмшиж байна.' };
        await db.query(
          `UPDATE service_providers SET owner_id = $2, verified_at = NOW(),
             registration_no = $3, license_no = $4, updated_at = NOW()
           WHERE id = $1`,
          [claim.provider_id, claim.user_id, claim.registration_no, claim.license_no]
        );
        // Ижил газрын бусад хүлээгдэж буй хүсэлтийг автоматаар татгалзана
        await db.query(
          `UPDATE provider_claims SET status = 'rejected', review_note = 'Өөр хүсэлт баталгаажсан.', decided_at = NOW()
           WHERE provider_id = $1 AND status = 'pending' AND id <> $2`,
          [claim.provider_id, claim.id]
        );
      }
      await db.query(
        'UPDATE provider_claims SET status = $2, review_note = $3, decided_at = NOW() WHERE id = $1',
        [claim.id, d.action === 'approve' ? 'approved' : 'rejected', d.action === 'reject' ? d.reason : null]
      );
      await audit(db, req.user.id, `claim.${d.action}`, claim.id);
      const u = await db.query('SELECT name, email FROM users WHERE id = $1', [claim.user_id]);
      return { provider: sp.rows[0], user: u.rows[0] };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });

    notifyOrg(result.user.email, result.user.name, d.action === 'approve', result.provider.name, d.reason);
    res.json({ message: d.action === 'approve' ? 'Эзэмшлийг баталгаажууллаа.' : 'Татгалзлаа.' });
  } catch (err) {
    next(err);
  }
});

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
      `SELECT articles.id, title, topic, photo, ${PUBLISHED_ISO}, (articles.published_at > NOW()) AS scheduled,
              articles.status, articles.review_note, u.name AS author_name, u.role AS author_role
       FROM articles LEFT JOIN users u ON u.id = articles.author_id
       ORDER BY (articles.status = 'pending') DESC, articles.published_at DESC, articles.id DESC`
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
      `SELECT id, title, topic, content, photo, status, ${PUBLISHED_ISO} FROM articles WHERE id = $1`,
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
        `INSERT INTO articles (title, topic, content, photo, published_at, author_id)
         VALUES ($1, $2, $3, $4, ${PUBLISHED_PARAM(5)}, $6) RETURNING id`,
        [data.title, data.topic, data.content, photo, data.published_at, req.user.id]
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

// =====================================================================
// Мэргэжилтэн (малын эмч): "Мэргэжилтэн болох" хүсэлт, эрх цуцлах
// =====================================================================

// Шийдвэрийг имэйлээр мэдэгдэх (амжилтгүй бол логт л бичнэ)
function notifyUser(email, subject, text, link) {
  sendEmail(email, subject, text, link ? { button: { text: 'Нээх', url: `${process.env.APP_URL}${link}` } } : {})
    .catch((err) => console.error('Мэдэгдлийн имэйл илгээж чадсангүй:', err.message));
}

// GET /api/admin/expert-requests?status=pending|approved|rejected
router.get('/expert-requests', async (req, res, next) => {
  try {
    const status = ['approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    const r = await pool.query(
      `SELECT er.id, er.license_no, er.clinic_name, er.note, er.status, er.review_note,
              er.endorsed_at, er.created_at, er.decided_at,
              u.id AS user_id, u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
              sp.id AS provider_id, sp.name AS provider_name, sp.phone AS provider_phone,
              (sp.verified_at IS NOT NULL) AS provider_verified
       FROM expert_requests er
       JOIN users u ON u.id = er.user_id
       LEFT JOIN service_providers sp ON sp.id = er.provider_id
       WHERE er.status = $1
       ORDER BY er.created_at ${status === 'pending' ? 'ASC' : 'DESC'}
       LIMIT 100`,
      [status]
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/expert-requests/:id/document — Үнэмлэх/дипломын зураг (зөвхөн админ).
// Хаалттай хавтаснаас уншина; хөтөч кэшлэхгүй.
router.get('/expert-requests/:id/document', async (req, res, next) => {
  try {
    const r = await pool.query('SELECT document FROM expert_requests WHERE id = $1', [toId(req.params.id)]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Олдсонгүй.' });
    res.set('Cache-Control', 'no-store');
    res.sendFile(privateFilePath(r.rows[0].document), (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Файл олдсонгүй.' });
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/expert-requests/:id  { action: approve|reject, reason }
router.patch('/expert-requests/:id', async (req, res, next) => {
  try {
    const d = readDecision(req.body);
    if (d.error) return res.status(400).json({ error: d.error });
    const result = await inTransaction(async (db) => {
      const r = await db.query(
        `SELECT er.*, u.role, u.name, u.email FROM expert_requests er JOIN users u ON u.id = er.user_id
         WHERE er.id = $1 AND er.status = 'pending' FOR UPDATE OF er`,
        [toId(req.params.id)]
      );
      const er = r.rows[0];
      if (!er) return { status: 404, error: 'Хүлээгдэж буй хүсэлт олдсонгүй.' };
      if (d.action === 'approve') {
        if (er.role !== 'user') return { status: 409, error: 'Хэрэглэгчийн эрх өөрчлөгдсөн байна (зөвхөн энгийн хэрэглэгчийг мэргэжилтэн болгоно).' };
        await db.query(
          `UPDATE users SET role = 'expert', expert_clinic = $2, expert_provider_id = $3, expert_verified_at = NOW()
           WHERE id = $1`,
          [er.user_id, er.clinic_name, er.provider_id]
        );
      }
      await db.query(
        'UPDATE expert_requests SET status = $2, review_note = $3, decided_at = NOW() WHERE id = $1',
        [er.id, d.action === 'approve' ? 'approved' : 'rejected', d.action === 'reject' ? d.reason : null]
      );
      await audit(db, req.user.id, `expert.${d.action}`, er.user_id);
      return er;
    });
    if (result.error) return res.status(result.status).json({ error: result.error });

    if (d.action === 'approve') {
      notifyUser(result.email, 'PetApp — та баталгаажсан мэргэжилтэн боллоо',
        `Сайн байна уу, ${result.name}!\n\nТаны "Мэргэжилтэн болох" хүсэлтийг админ баталгаажууллаа. Одоо "Зөвлөгөө" хэсэгт нийтлэл бичих боломжтой. ` +
        'Таны нийтлэл дээр "✔ Баталгаажсан малын эмч" тэмдэг харагдана.', '/my-articles.html');
    } else {
      notifyUser(result.email, 'PetApp — мэргэжилтний хүсэлт татгалзсан',
        `Сайн байна уу, ${result.name}!\n\nТаны "Мэргэжилтэн болох" хүсэлтийг зөвшөөрсөнгүй.\nШалтгаан: ${d.reason}\n\nМэдээллээ засаад дахин хүсэлт гаргах боломжтой.`, '/profile.html');
    }
    res.json({ message: d.action === 'approve' ? 'Мэргэжилтэн боллоо.' : 'Татгалзлаа.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/experts — Одоогийн мэргэжилтнүүд
router.get('/experts', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT u.id, u.name, u.email, u.expert_clinic, u.expert_verified_at,
              (SELECT COUNT(*)::int FROM articles WHERE author_id = u.id AND status = 'published') AS article_count
       FROM users u WHERE u.role = 'expert' ORDER BY u.expert_verified_at DESC NULLS LAST`
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/experts/:id/revoke  { reason } — Мэргэжилтний эрх цуцлах.
// Нийтлэлүүд нь үлдэнэ, гэхдээ "Баталгаажсан малын эмч" тэмдэг харагдахаа болино.
router.post('/experts/:id/revoke', async (req, res, next) => {
  try {
    const reason = String(req.body.reason ?? '').trim();
    if (reason.length < 3 || reason.length > 255) return res.status(400).json({ error: 'Шалтгаанаа бичнэ үү (3-255 тэмдэгт).' });
    const user = await inTransaction(async (db) => {
      const r = await db.query(
        `UPDATE users SET role = 'user', expert_verified_at = NULL
         WHERE id = $1 AND role = 'expert' RETURNING id, name, email`,
        [toId(req.params.id)]
      );
      if (!r.rows[0]) return null;
      await audit(db, req.user.id, 'expert.revoke', r.rows[0].id);
      return r.rows[0];
    });
    if (!user) return res.status(404).json({ error: 'Мэргэжилтэн олдсонгүй.' });
    notifyUser(user.email, 'PetApp — мэргэжилтний эрх цуцлагдлаа',
      `Сайн байна уу, ${user.name}!\n\nТаны мэргэжилтний эрхийг цуцаллаа.\nШалтгаан: ${reason}`);
    res.json({ message: 'Эрхийг цуцаллаа.' });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/articles/:id/review  { action: approve|reject, reason }
// Мэргэжилтний шалгалт хүлээж буй нийтлэлийг нийтлэх / татгалзах
router.patch('/articles/:id/review', async (req, res, next) => {
  try {
    const d = readDecision(req.body);
    if (d.error) return res.status(400).json({ error: d.error });
    const result = await inTransaction(async (db) => {
      const r = await db.query(
        `UPDATE articles SET status = $2::varchar,
           published_at = CASE WHEN $2::varchar = 'published' THEN NOW() ELSE published_at END,
           review_note = $3
         WHERE id = $1 AND status = 'pending' RETURNING id, title, author_id`,
        [toId(req.params.id), d.action === 'approve' ? 'published' : 'rejected', d.action === 'reject' ? d.reason : null]
      );
      if (!r.rows[0]) return null;
      await audit(db, req.user.id, `article.${d.action}`, r.rows[0].id);
      const u = r.rows[0].author_id ? (await db.query('SELECT name, email FROM users WHERE id = $1', [r.rows[0].author_id])).rows[0] : null;
      return { article: r.rows[0], author: u };
    });
    if (!result) return res.status(404).json({ error: 'Шалгалт хүлээж буй нийтлэл олдсонгүй.' });
    if (result.author) {
      notifyUser(result.author.email,
        d.action === 'approve' ? 'PetApp — нийтлэл тань нийтлэгдлээ' : 'PetApp — нийтлэлд засвар хэрэгтэй',
        d.action === 'approve'
          ? `"${result.article.title}" нийтлэл тань нийтлэгдлээ. Баярлалаа!`
          : `"${result.article.title}" нийтлэлийг нийтлэхээс өмнө засах шаардлагатай.\nТайлбар: ${d.reason}`,
        d.action === 'approve' ? `/article.html?id=${result.article.id}` : '/my-articles.html');
    }
    res.json({ message: d.action === 'approve' ? 'Нийтлэгдлээ.' : 'Буцаалаа.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
