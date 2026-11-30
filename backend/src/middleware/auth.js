// Нэвтрэлт болон эрхийн шалгалт (NFR-12, NFR-13: RBAC).
const jwt = require('jsonwebtoken');

// 1) Хүсэлтийн толгойд "Authorization: Bearer <token>" байгаа эсэхийг шалгана.
//    Токен зөв бол req.user = { id, role } болгоно.
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Нэвтрэх шаардлагатай.' });
  }
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.user = { id: payload.id, role: payload.role };
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Нэвтрэлтийн хугацаа дууссан. Дахин нэвтэрнэ үү.' });
  }
}

// 2) Зөвхөн админ эрхтэй хэрэглэгчийг нэвтрүүлнэ. requireAuth-ийн дараа ашиглана.
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Энэ үйлдлийг хийх эрхгүй байна.' });
  }
  next();
}

module.exports = { requireAuth, requireAdmin };
