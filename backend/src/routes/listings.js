// =====================================================================
// UC-01: Алдсан/олдсон зар харах, хайх
// UC-06: Зар нийтлэх, засах, устгах, төлөв солих, хуваалцах
// =====================================================================
const express = require('express');
const rateLimit = require('express-rate-limit');
const QRCode = require('qrcode');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const optionalAuth = require('../middleware/optionalAuth');
const { upload, saveImage, deleteImage } = require('../utils/upload');
const { isText } = require('../utils/validate');
const { sendEmail } = require('../utils/mailer');

const router = express.Router();

const TYPES = ['lost', 'found'];
const STATUSES = ['active', 'found', 'returned', 'closed']; // 'hidden'-ийг зөвхөн админ тавина
const PAGE_SIZE = 12;

// NFR-21: Нэг хэрэглэгч 1 цагт 5-аас олон зар нийтлэхгүй (спамаас хамгаална)
const postLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  skipFailedRequests: true, // алдаатай (амжилтгүй) оролдлогыг тоолохгүй
  keyGenerator: (req) => 'user-' + req.user.id,
  message: { error: 'Та 1 цагийн дотор хэт олон зар нийтэлсэн байна. Түр хүлээнэ үү.' },
});

// NFR-22: Байршлыг ойролцоогоор (2 оронтой ≈ 1 км) харуулна
function roundCoord(value) {
  return value == null ? null : Math.round(Number(value) * 100) / 100;
}

// Өгөгдлийн сангийн мөрийг хөтөч рүү илгээх хэлбэрт оруулна
function toPublic(row, viewer) {
  const isOwner = viewer && viewer.id === row.user_id;
  return {
    id: row.id,
    type: row.type,
    species: row.species,
    color: row.color,
    features: row.features,
    location: row.location,
    lat: isOwner ? Number(row.lat) || null : roundCoord(row.lat),
    lng: isOwner ? Number(row.lng) || null : roundCoord(row.lng),
    event_date: row.event_date,
    description: row.description,
    photo: row.photo,
    status: row.status,
    created_at: row.created_at,
    pet_id: row.pet_id,
    user_id: row.user_id,
    author_name: row.author_name,
    // NFR-16: Утасны дугаарыг зөвхөн нэвтэрсэн хэрэглэгчид харуулна
    author_phone: viewer ? row.author_phone : null,
    is_owner: !!isOwner,
  };
}

// Маягтаас ирсэн утгуудыг шалгаад цэвэр объект буцаана. Алдаа байвал { error }.
function readListingForm(body) {
  const f = {
    type: body.type,
    species: (body.species || '').trim(),
    color: (body.color || '').trim() || null,
    features: (body.features || '').trim() || null,
    location: (body.location || '').trim(),
    lat: body.lat ? Number(body.lat) : null,
    lng: body.lng ? Number(body.lng) : null,
    event_date: body.event_date,
    description: (body.description || '').trim() || null,
    pet_id: body.pet_id ? Number(body.pet_id) : null,
  };
  if (!TYPES.includes(f.type)) return { error: 'Зарын төрлийг сонгоно уу (алдсан / олдсон).' };
  if (!isText(f.species, 30)) return { error: 'Амьтны төрлийг оруулна уу.' };
  if (!isText(f.location, 255)) return { error: 'Байршлаа оруулна уу.' };
  if (f.color && f.color.length > 50) return { error: 'Өнгө 50 тэмдэгтээс ихгүй.' };
  if (f.features && f.features.length > 255) return { error: 'Онцлог шинж 255 тэмдэгтээс ихгүй.' };
  if (f.description && f.description.length > 2000) return { error: 'Тайлбар 2000 тэмдэгтээс ихгүй.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.event_date || '') || new Date(f.event_date) > new Date()) {
    return { error: 'Алга болсон / олдсон огноог зөв оруулна уу (ирээдүйн огноо байж болохгүй).' };
  }
  if ((f.lat != null && (isNaN(f.lat) || f.lat < -90 || f.lat > 90)) ||
      (f.lng != null && (isNaN(f.lng) || f.lng < -180 || f.lng > 180))) {
    return { error: 'Газрын зургийн байршил буруу байна.' };
  }
  return { data: f };
}

// Зар + нийтлэгчийн нэр, утсыг нэг дор авах SQL
const SELECT_LISTING = `
  SELECT l.*, u.name AS author_name, u.phone AS author_phone
  FROM listings l JOIN users u ON u.id = l.user_id`;

// Зарыг ID-аар авч, эзэмшигч мөн эсэхийг шалгах туслах функц
async function getOwnListing(id, userId) {
  const r = await pool.query('SELECT * FROM listings WHERE id = $1', [id]);
  const row = r.rows[0];
  if (!row) return { status: 404, error: 'Зар олдсонгүй.' };
  if (row.user_id !== userId) return { status: 403, error: 'Зөвхөн өөрийн зарыг өөрчлөх боломжтой.' };
  return { row };
}

// ---------------------------------------------------------------
// GET /api/listings — Зарын жагсаалт, шүүлт, хайлт (FR-02..05, UC-01.1)
//   ?type=lost|found  &species=Нохой  &q=түлхүүр үг  &status=active  &page=1
// ---------------------------------------------------------------
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const where = ["l.status <> 'hidden'"];
    const params = [];
    // Шүүлт бүрийг параметрээр нэмнэ ($1, $2 ...)
    if (TYPES.includes(req.query.type)) {
      params.push(req.query.type);
      where.push(`l.type = $${params.length}`);
    }
    if (req.query.species) {
      params.push(req.query.species);
      where.push(`l.species ILIKE $${params.length}`);
    }
    // Төлөв өгөөгүй бол зөвхөн идэвхтэй зарыг харуулна
    const status = STATUSES.includes(req.query.status) ? req.query.status : 'active';
    params.push(status);
    where.push(`l.status = $${params.length}`);
    if (req.query.q) {
      params.push('%' + req.query.q + '%');
      const p = `$${params.length}`;
      where.push(`(l.species ILIKE ${p} OR l.color ILIKE ${p} OR l.features ILIKE ${p}
                   OR l.location ILIKE ${p} OR l.description ILIKE ${p})`);
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const whereSql = 'WHERE ' + where.join(' AND ');

    const total = await pool.query(`SELECT COUNT(*) FROM listings l ${whereSql}`, params);
    const rows = await pool.query(
      `${SELECT_LISTING} ${whereSql} ORDER BY l.created_at DESC
       LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
      params
    );
    res.json({
      items: rows.rows.map((r) => toPublic(r, req.user)),
      page,
      pages: Math.max(1, Math.ceil(Number(total.rows[0].count) / PAGE_SIZE)),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/listings/mine — Өөрийн заруудын жагсаалт (FR-37)
router.get('/mine', requireAuth, async (req, res, next) => {
  try {
    const r = await pool.query(
      `${SELECT_LISTING} WHERE l.user_id = $1 ORDER BY l.created_at DESC`,
      [req.user.id]
    );
    res.json(r.rows.map((row) => toPublic(row, req.user)));
  } catch (err) {
    next(err);
  }
});

// GET /api/listings/:id — Зарын дэлгэрэнгүй (FR-06, UC-01.2)
router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const r = await pool.query(`${SELECT_LISTING} WHERE l.id = $1`, [req.params.id]);
    const row = r.rows[0];
    const isAdmin = req.user && req.user.role === 'admin';
    const isOwner = req.user && row && row.user_id === req.user.id;
    if (!row || (row.status === 'hidden' && !isOwner && !isAdmin)) {
      return res.status(404).json({ error: 'Зар олдсонгүй.' });
    }
    res.json(toPublic(row, req.user));
  } catch (err) {
    next(err);
  }
});

// GET /api/listings/:id/qr — Зарын холбоосын QR код (PNG) (UC-06.6)
router.get('/:id/qr', async (req, res, next) => {
  try {
    const url = `${process.env.APP_URL}/listing/${Number(req.params.id)}`;
    const png = await QRCode.toBuffer(url, { width: 400, margin: 1 });
    res.type('png').send(png);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// POST /api/listings — Зар нийтлэх (FR-35, FR-36, UC-06.1, UC-06.2)
// multipart/form-data: талбарууд + photo (зураг)
// ---------------------------------------------------------------
router.post('/', requireAuth, postLimiter, upload.single('photo'), async (req, res, next) => {
  try {
    // UC-04.4: зөвшөөрлөө цуцалсан хэрэглэгч зар нийтлэхгүй
    const u = await pool.query('SELECT consent_given FROM users WHERE id = $1', [req.user.id]);
    if (!u.rows[0].consent_given) {
      return res.status(403).json({ error: 'Зар нийтлэхийн тулд профайл хэсэгт хувийн мэдээллийн зөвшөөрөл өгнө үү.' });
    }

    const { data, error } = readListingForm(req.body);
    if (error) return res.status(400).json({ error });

    // UC-06.3: Амьтны профайлаас бөглөсөн бол тухайн амьтан өөрийнх эсэхийг шалгана
    if (data.pet_id) {
      const p = await pool.query('SELECT id FROM pets WHERE id = $1 AND owner_id = $2', [data.pet_id, req.user.id]);
      if (!p.rows[0]) data.pet_id = null;
    }

    let photo = await saveImage(req.file);
    // Шинэ зураг оруулаагүй ч амьтны профайлын зургийг ашиглаж болно
    if (!photo && data.pet_id) {
      const p = await pool.query('SELECT photo FROM pets WHERE id = $1', [data.pet_id]);
      photo = p.rows[0].photo;
    }

    const r = await pool.query(
      `INSERT INTO listings (user_id, pet_id, type, species, color, features, location,
                             lat, lng, event_date, description, photo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [req.user.id, data.pet_id, data.type, data.species, data.color, data.features,
       data.location, data.lat, data.lng, data.event_date, data.description, photo]
    );
    res.status(201).json({ id: r.rows[0].id });
  } catch (err) {
    next(err);
  }
});

// PUT /api/listings/:id — Зар засах (FR-38, UC-06.4)
router.put('/:id', requireAuth, upload.single('photo'), async (req, res, next) => {
  try {
    const own = await getOwnListing(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });

    const { data, error } = readListingForm(req.body);
    if (error) return res.status(400).json({ error });

    let photo = own.row.photo;
    if (req.file) {
      photo = await saveImage(req.file);
      deleteImage(own.row.photo);
    }

    await pool.query(
      `UPDATE listings SET type=$2, species=$3, color=$4, features=$5, location=$6,
         lat=$7, lng=$8, event_date=$9, description=$10, photo=$11
       WHERE id = $1`,
      [own.row.id, data.type, data.species, data.color, data.features, data.location,
       data.lat, data.lng, data.event_date, data.description, photo]
    );
    res.json({ id: own.row.id });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/listings/:id/status — Төлөв солих (FR-40, UC-06.5)
router.patch('/:id/status', requireAuth, async (req, res, next) => {
  try {
    const own = await getOwnListing(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });
    if (own.row.status === 'hidden') {
      return res.status(403).json({ error: 'Админ нуусан зарын төлвийг өөрчлөх боломжгүй.' });
    }
    if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Төлөв буруу байна.' });
    await pool.query('UPDATE listings SET status = $2 WHERE id = $1', [own.row.id, req.body.status]);
    res.json({ status: req.body.status });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/listings/:id — Зар устгах (FR-39)
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const own = await getOwnListing(req.params.id, req.user.id);
    if (own.error) return res.status(own.status).json({ error: own.error });
    await pool.query('DELETE FROM listings WHERE id = $1', [own.row.id]);
    // Амьтны профайлын зургийг устгахгүйн тулд pet_id-тай зарын зургийг үлдээнэ
    if (!own.row.pet_id) deleteImage(own.row.photo);
    res.json({ message: 'Зар устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// Зарын хариу (FR-42, UC-01.4)
// ---------------------------------------------------------------

// GET /api/listings/:id/replies — Зарын эзэн бүх хариуг, бусад нь зөвхөн өөрийнхөө хариуг харна
router.get('/:id/replies', requireAuth, async (req, res, next) => {
  try {
    const l = await pool.query('SELECT user_id FROM listings WHERE id = $1', [req.params.id]);
    if (!l.rows[0]) return res.status(404).json({ error: 'Зар олдсонгүй.' });
    const isOwner = l.rows[0].user_id === req.user.id;

    const r = await pool.query(
      `SELECT r.id, r.message, r.created_at, u.name AS author_name, u.phone AS author_phone, u.email AS author_email
       FROM listing_replies r JOIN users u ON u.id = r.user_id
       WHERE r.listing_id = $1 ${isOwner ? '' : 'AND r.user_id = $2'}
       ORDER BY r.created_at`,
      isOwner ? [req.params.id] : [req.params.id, req.user.id]
    );
    // Эзэн хариугаа үзсэн тул 🔔 мэдэгдлүүдийг уншсан болгоно
    if (isOwner) {
      await pool.query('UPDATE listing_replies SET read_at = NOW() WHERE listing_id = $1 AND read_at IS NULL', [req.params.id]);
    }
    res.json({ is_owner: isOwner, items: r.rows });
  } catch (err) {
    next(err);
  }
});

// NFR-21: хариу/мэдээллийг 1 цагт 20-оос хэтрүүлэхгүй
const replyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => 'user-' + req.user.id,
  message: { error: 'Хэт олон хариу илгээсэн байна. Түр хүлээнэ үү.' },
});

// POST /api/listings/:id/replies — Зарт хариу бичих
router.post('/:id/replies', requireAuth, replyLimiter, async (req, res, next) => {
  try {
    const { message } = req.body;
    if (!isText(message, 1000)) return res.status(400).json({ error: 'Хариу 1-1000 тэмдэгт байна.' });
    const l = await pool.query(
      `SELECT l.id, l.user_id, l.type, l.species, u.email AS owner_email, u.name AS owner_name
       FROM listings l JOIN users u ON u.id = l.user_id
       WHERE l.id = $1 AND l.status <> 'hidden' AND u.is_active`,
      [Number(req.params.id) || 0]
    );
    const listing = l.rows[0];
    if (!listing) return res.status(404).json({ error: 'Зар олдсонгүй.' });

    await pool.query(
      'INSERT INTO listing_replies (listing_id, user_id, message) VALUES ($1, $2, $3)',
      [listing.id, req.user.id, message.trim()]
    );

    // Зарын эзэнд имэйлээр мэдэгдэнэ (өөрийн зарт бичсэн бол үгүй).
    // Хариу аль хэдийн хадгалагдсан тул имэйл амжилтгүй болсон ч хэрэглэгчид алдаа өгөхгүй.
    if (listing.user_id !== req.user.id) {
      const u = await pool.query('SELECT name FROM users WHERE id = $1', [req.user.id]);
      const link = `${process.env.APP_URL}/listing/${listing.id}`;
      sendEmail(
        listing.owner_email,
        `PetApp — таны зарт хариу ирлээ (${listing.species})`,
        `Сайн байна уу, ${listing.owner_name}!\n\n` +
          `${u.rows[0].name} таны "${listing.type === 'lost' ? 'Алдсан' : 'Олдсон'}: ${listing.species}" зарт хариу бичлээ:\n\n` +
          `"${message.trim().slice(0, 500)}"\n\n` +
          'Холбоо барих мэдээллийг зарын хуудаснаас харна уу.',
        { button: { text: 'Хариуг харах', url: link } }
      ).catch((err) => console.error('Хариуны имэйл илгээж чадсангүй:', err.message));
    }
    res.status(201).json({ message: 'Хариу илгээгдлээ. Зарын эзэн тантай холбогдоно.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
