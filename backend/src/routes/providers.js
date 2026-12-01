// =====================================================================
// UC-02: Үйлчилгээний газар хайх (мал эмнэлэг, салон, өдөр өнжүүлэх, дэлгүүр)
//   - Ангиллаар шүүх, нэр/хаягаар хайх
//   - Хэрэглэгчийн байршлаас зай тооцож ойрыг нь эхэлж харуулах
//   - Үнийн мэдээлэл, үйлчилгээгээр үнэ харьцуулах
// UC-07: Сэтгэгдэл, үнэлгээ (1-5 од)
//   - Нэг хэрэглэгч нэг газарт нэг л сэтгэгдэл (засах, устгах боломжтой)
//   - Админ нуусан (hidden) сэтгэгдэл дундаж үнэлгээнд орохгүй
// Газар нэмэх, засах нь админы хэсэгт (5-р шат, UC-08).
// =====================================================================
const express = require('express');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const optionalAuth = require('../middleware/optionalAuth');
const { isText } = require('../utils/validate');

const router = express.Router();

const CATEGORIES = ['clinic', 'grooming', 'boarding', 'shop'];
const REVIEW_PAGE_SIZE = 10;

// Хоёр цэгийн хоорондох зайг (км) тооцох SQL — Haversine томьёо.
// $lat, $lng нь хэрэглэгчийн байршил; sp.lat, sp.lng нь газрын байршил.
// 6371 нь дэлхийн радиус (км).
function distanceSql(latParam, lngParam) {
  return `(6371 * 2 * ASIN(SQRT(
      POWER(SIN(RADIANS(sp.lat::float8 - ${latParam}) / 2), 2) +
      COS(RADIANS(${latParam})) * COS(RADIANS(sp.lat::float8)) *
      POWER(SIN(RADIANS(sp.lng::float8 - ${lngParam}) / 2), 2)
    )))`;
}

// Газар бүрийн дундаж үнэлгээ, сэтгэгдлийн тоо (зөвхөн харагдах сэтгэгдлээр)
const RATING_JOIN = `
  LEFT JOIN LATERAL (
    SELECT ROUND(AVG(rating)::numeric, 1)::float8 AS avg_rating, COUNT(*)::int AS review_count
    FROM reviews WHERE provider_id = sp.id AND status = 'visible'
  ) rt ON TRUE`;

// Хөтөч рүү илгээх газрын мэдээлэл
function toProvider(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    address: row.address,
    phone: row.phone,
    work_hours: row.work_hours,
    lat: Number(row.lat),
    lng: Number(row.lng),
    updated_at: row.updated_at,
    description: row.description,
    photo: row.photo,
    // Админ эзэмшлийг (улсын бүртгэл, тусгай зөвшөөрөл) шалгаж баталгаажуулсан эсэх
    verified: !!row.verified_at,
    // Эзэнгүй (админы оруулсан) газар — "Энэ миний байгууллага" хүсэлт гаргаж болно
    claimable: !row.owner_id,
    avg_rating: row.avg_rating,
    review_count: row.review_count || 0,
    // Байршил өгөөгүй үед зай тооцохгүй (null)
    distance_km: row.distance_km == null ? null : Math.round(row.distance_km * 10) / 10,
  };
}

// Координат зөв эсэхийг шалгаад тоо болгоно. Буруу бол null.
function readCoord(value, limit) {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

// ---------------------------------------------------------------
// GET /api/providers — Газрын жагсаалт
//   ?category=clinic  &q=нэр/хаяг  &service=Галзуу (тухайн үйлчилгээтэй газар)
//   &lat=47.9&lng=106.9  &radius=5 (км)  &sort=distance|rating|name
// ---------------------------------------------------------------
router.get('/', async (req, res, next) => {
  try {
    const params = [];
    // Зөвхөн нийтлэгдсэн (админ зөвшөөрсөн) газрууд. Хүлээгдэж буй, татгалзсан нь харагдахгүй.
    const where = ["sp.status = 'approved'"];
    const lat = readCoord(req.query.lat, 90);
    const lng = readCoord(req.query.lng, 180);
    const hasLocation = lat !== null && lng !== null;

    // Байршил өгсөн бол зай тооцох багана нэмнэ
    let distanceCol = 'NULL::float8';
    if (hasLocation) {
      params.push(lat, lng);
      distanceCol = distanceSql('$1', '$2');
    }

    if (CATEGORIES.includes(req.query.category)) {
      params.push(req.query.category);
      where.push(`sp.category = $${params.length}`);
    }
    if (req.query.q) {
      params.push('%' + String(req.query.q).trim() + '%');
      where.push(`(sp.name ILIKE $${params.length} OR sp.address ILIKE $${params.length})`);
    }
    if (req.query.service) {
      // Тухайн үйлчилгээг үзүүлдэг (үнийн жагсаалтад нь байгаа) газрууд
      params.push('%' + String(req.query.service).trim() + '%');
      where.push(`EXISTS (SELECT 1 FROM price_items pi WHERE pi.provider_id = sp.id AND pi.service_name ILIKE $${params.length})`);
    }

    // Дотор талд зайг тооцоод, гадна талд радиусаар шүүнэ
    let outerWhere = '';
    const radius = Number(req.query.radius);
    if (hasLocation && radius > 0 && radius <= 100) {
      params.push(radius);
      outerWhere = `WHERE distance_km <= $${params.length}`;
    }

    // Эрэмбэ: байршил байвал анхдагчаар ойроос нь
    const sort = req.query.sort || (hasLocation ? 'distance' : 'rating');
    const orderBy = {
      distance: hasLocation ? 'distance_km' : 'name',
      rating: 'avg_rating DESC NULLS LAST, review_count DESC, name',
      name: 'name',
    }[sort] || 'name';

    const r = await pool.query(
      `SELECT * FROM (
         SELECT sp.*, rt.avg_rating, rt.review_count, ${distanceCol} AS distance_km
         FROM service_providers sp ${RATING_JOIN}
         WHERE ${where.join(' AND ')}
       ) t ${outerWhere}
       ORDER BY ${orderBy}
       LIMIT 100`,
      params
    );
    res.json(r.rows.map(toProvider));
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// Үнэ харьцуулах (UC-02). /:id-аас ӨМНӨ байх ёстой.
// ---------------------------------------------------------------

// GET /api/providers/services — Бүх үйлчилгээний нэр (хайлтын санал болгох жагсаалт)
router.get('/services', async (req, res, next) => {
  try {
    const r = await pool.query(
      `SELECT DISTINCT pi.service_name FROM price_items pi
       JOIN service_providers sp ON sp.id = pi.provider_id AND sp.status = 'approved'
       ORDER BY pi.service_name`
    );
    res.json(r.rows.map((x) => x.service_name));
  } catch (err) {
    next(err);
  }
});

// GET /api/providers/prices?q=Галзуу — Тухайн үйлчилгээний үнийг газар бүрээр, хямдаас нь
router.get('/prices', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json([]);
    const r = await pool.query(
      `SELECT pi.id, pi.service_name, pi.price, pi.source, pi.updated_at,
              sp.id AS provider_id, sp.name AS provider_name, sp.category, sp.address, sp.phone,
              (sp.verified_at IS NOT NULL) AS verified
       FROM price_items pi JOIN service_providers sp ON sp.id = pi.provider_id
       WHERE pi.service_name ILIKE $1 AND sp.status = 'approved'
       ORDER BY pi.price, sp.name
       LIMIT 100`,
      ['%' + q + '%']
    );
    res.json(r.rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/providers/:id — Газрын дэлгэрэнгүй + үнийн жагсаалт + үнэлгээний тархалт
router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(404).json({ error: 'Газар олдсонгүй.' });

    const r = await pool.query(
      `SELECT sp.*, rt.avg_rating, rt.review_count
       FROM service_providers sp ${RATING_JOIN} WHERE sp.id = $1 AND sp.status = 'approved'`,
      [id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Газар олдсонгүй.' });
    // Байгууллагын самбарт "хэдэн удаа үзсэн" харуулахын тулд тоолно
    await pool.query('UPDATE service_providers SET view_count = view_count + 1 WHERE id = $1', [id]);

    const prices = await pool.query(
      `SELECT id, service_name, price, source, updated_at
       FROM price_items WHERE provider_id = $1 ORDER BY service_name`,
      [id]
    );
    // Од тус бүрээр хэдэн сэтгэгдэл байгааг (5★: 12, 4★: 3 ...) тоолно
    const dist = await pool.query(
      `SELECT rating, COUNT(*)::int AS count FROM reviews
       WHERE provider_id = $1 AND status = 'visible' GROUP BY rating`,
      [id]
    );
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    dist.rows.forEach((d) => { distribution[d.rating] = d.count; });

    res.json({ ...toProvider(r.rows[0]), prices: prices.rows, distribution });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------
// UC-07: Сэтгэгдэл
// ---------------------------------------------------------------

// Сэтгэгдлийн маягтыг шалгах
function readReviewForm(body) {
  const rating = Number(body.rating);
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Үнэлгээг 1-5 одоор сонгоно уу.' };
  if (!isText(comment, 1000) || comment.length < 3) return { error: 'Сэтгэгдэл 3-1000 тэмдэгт байна.' };
  return { data: { rating, comment } };
}

// Газар байгаа эсэхийг шалгах
async function providerExists(id) {
  const r = await pool.query("SELECT id FROM service_providers WHERE id = $1 AND status = 'approved'", [Number(id) || 0]);
  return !!r.rows[0];
}

// GET /api/providers/:id/reviews?page=1 — Сэтгэгдлийн жагсаалт (шинэ нь эхэнд)
// Нэвтэрсэн бол өөрийн сэтгэгдлийг (нуугдсан ч) my_review-д тусад нь буцаана.
router.get('/:id/reviews', optionalAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id) || 0;
    if (!(await providerExists(id))) return res.status(404).json({ error: 'Газар олдсонгүй.' });

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const total = await pool.query(
      "SELECT COUNT(*)::int AS n FROM reviews WHERE provider_id = $1 AND status = 'visible'",
      [id]
    );
    const r = await pool.query(
      `SELECT rv.id, rv.rating, rv.comment, rv.created_at, rv.updated_at, rv.user_id, u.name AS author_name
       FROM reviews rv JOIN users u ON u.id = rv.user_id
       WHERE rv.provider_id = $1 AND rv.status = 'visible'
       ORDER BY rv.created_at DESC
       LIMIT ${REVIEW_PAGE_SIZE} OFFSET ${(page - 1) * REVIEW_PAGE_SIZE}`,
      [id]
    );

    let myReview = null;
    if (req.user) {
      const m = await pool.query(
        'SELECT id, rating, comment, status, created_at, updated_at FROM reviews WHERE provider_id = $1 AND user_id = $2',
        [id, req.user.id]
      );
      myReview = m.rows[0] || null;
    }

    res.json({
      items: r.rows.map((x) => ({
        id: x.id,
        rating: x.rating,
        comment: x.comment,
        created_at: x.created_at,
        edited: !!x.updated_at,
        author_name: x.author_name,
        is_mine: !!req.user && req.user.id === x.user_id, // user_id-г өөрийг нь илгээхгүй
      })),
      page,
      pages: Math.max(1, Math.ceil(total.rows[0].n / REVIEW_PAGE_SIZE)),
      my_review: myReview,
    });
  } catch (err) {
    next(err);
  }
});

// NFR-21: Спамаас хамгаалах — 1 цагт 10-аас олон сэтгэгдэл бичих/засахгүй
const reviewLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => 'user-' + req.user.id,
  message: { error: 'Хэт олон сэтгэгдэл илгээсэн байна. Түр хүлээнэ үү.' },
});

// POST /api/providers/:id/reviews — Сэтгэгдэл бичих
router.post('/:id/reviews', requireAuth, reviewLimiter, async (req, res, next) => {
  try {
    const id = Number(req.params.id) || 0;
    if (!(await providerExists(id))) return res.status(404).json({ error: 'Газар олдсонгүй.' });

    // Байгууллага өөрийгөө үнэлж, үнэлгээгээ хөөргөхөөс сэргийлнэ
    const own = await pool.query('SELECT 1 FROM service_providers WHERE id = $1 AND owner_id = $2', [id, req.user.id]);
    if (own.rows[0]) return res.status(403).json({ error: 'Өөрийн байгууллагад сэтгэгдэл бичих боломжгүй.' });

    // UC-04.4: зөвшөөрлөө цуцалсан хэрэглэгч нийтэд харагдах контент оруулахгүй
    const u = await pool.query('SELECT consent_given FROM users WHERE id = $1', [req.user.id]);
    if (!u.rows[0].consent_given) {
      return res.status(403).json({ error: 'Сэтгэгдэл бичихийн тулд профайл хэсэгт хувийн мэдээллийн зөвшөөрөл өгнө үү.' });
    }

    const { data, error } = readReviewForm(req.body);
    if (error) return res.status(400).json({ error });

    try {
      const r = await pool.query(
        'INSERT INTO reviews (provider_id, user_id, rating, comment) VALUES ($1, $2, $3, $4) RETURNING id',
        [id, req.user.id, data.rating, data.comment]
      );
      res.status(201).json({ id: r.rows[0].id });
    } catch (err) {
      // UNIQUE (provider_id, user_id): нэг газарт хоёр дахь сэтгэгдэл
      if (err.code === '23505') {
        return res.status(409).json({ error: 'Та энэ газарт аль хэдийн сэтгэгдэл бичсэн байна. Засах боломжтой.' });
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

// PUT /api/providers/:id/reviews/mine — Өөрийн сэтгэгдлийг засах
router.put('/:id/reviews/mine', requireAuth, reviewLimiter, async (req, res, next) => {
  try {
    const { data, error } = readReviewForm(req.body);
    if (error) return res.status(400).json({ error });

    const cur = await pool.query(
      'SELECT id, status FROM reviews WHERE provider_id = $1 AND user_id = $2',
      [Number(req.params.id) || 0, req.user.id]
    );
    if (!cur.rows[0]) return res.status(404).json({ error: 'Сэтгэгдэл олдсонгүй.' });
    // Админ нуусан сэтгэгдлийг засаж буцааж гаргахаас сэргийлнэ
    if (cur.rows[0].status === 'hidden') {
      return res.status(403).json({ error: 'Админ нуусан сэтгэгдлийг засах боломжгүй. Устгаад шинээр бичнэ үү.' });
    }

    await pool.query(
      'UPDATE reviews SET rating = $2, comment = $3, updated_at = NOW() WHERE id = $1',
      [cur.rows[0].id, data.rating, data.comment]
    );
    res.json({ id: cur.rows[0].id });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/providers/:id/reviews/mine — Өөрийн сэтгэгдлийг устгах
router.delete('/:id/reviews/mine', requireAuth, async (req, res, next) => {
  try {
    const r = await pool.query(
      'DELETE FROM reviews WHERE provider_id = $1 AND user_id = $2 RETURNING id',
      [Number(req.params.id) || 0, req.user.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Сэтгэгдэл олдсонгүй.' });
    res.json({ message: 'Сэтгэгдэл устгагдлаа.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
