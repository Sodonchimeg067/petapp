// Нэвтрэлт болон эрхийн шалгалт (NFR-12, NFR-13: RBAC).
const jwt = require('jsonwebtoken');
const pool = require('../db');

// 1) Хүсэлтийн толгойд "Authorization: Bearer <token>" байгаа эсэхийг шалгана.
//    Токен зөв бол req.user = { id, role } болгоно.
//
//    Токен дотор бичигдсэн role-д бүрэн итгэхгүй: өгөгдлийн сангаас тухайн
//    хэрэглэгч одоо ч идэвхтэй эсэх, ямар эрхтэй болохыг шалгана. Ингэснээр
//    админ хэрэглэгчийг идэвхгүй болгомогц (UC-08) токен нь шууд хүчингүй болно —
//    хугацаа нь (2 цаг) дуусахыг хүлээхгүй.
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Нэвтрэх шаардлагатай.' });
  }
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: 'Нэвтрэлтийн хугацаа дууссан. Дахин нэвтэрнэ үү.' });
  }
  try {
    const r = await pool.query('SELECT role, is_active FROM users WHERE id = $1', [payload.id]);
    const user = r.rows[0];
    // Бүртгэл устсан эсвэл идэвхгүй болсон бол 401 — хөтөч нэвтрэх хуудас руу шилжүүлнэ
    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'Таны бүртгэл идэвхгүй болсон байна. Админд хандана уу.' });
    }
    req.user = { id: payload.id, role: user.role };
    next();
  } catch (err) {
    next(err);
  }
}

// 2) Зөвхөн админ эрхтэй хэрэглэгчийг нэвтрүүлнэ. requireAuth-ийн дараа ашиглана.
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Энэ үйлдлийг хийх эрхгүй байна.' });
  }
  next();
}

// 3) Заасан эрхүүдийн аль нэгтэй хэрэглэгчийг л нэвтрүүлнэ. requireAuth-ийн дараа.
//    Жишээ: router.post('/', requireAuth, requireRole('expert', 'admin'), ...)
//    Товч нуух нь хангалтгүй — эрхийг заавал сервер дээр шалгана.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Энэ үйлдлийг хийх эрхгүй байна.' });
    }
    next();
  };
}

module.exports = { requireAuth, requireAdmin, requireRole };
