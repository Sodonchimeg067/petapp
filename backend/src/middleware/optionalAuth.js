// Нэвтрэх заавал биш хуудсанд ашиглана.
// Токен байвал req.user-ийг бөглөнө, байхгүй бол зочин гэж үзээд үргэлжилнэ.
const jwt = require('jsonwebtoken');

function optionalAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    try {
      const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
      req.user = { id: payload.id, role: payload.role };
    } catch (e) { /* хүчингүй токен: зочин гэж үзнэ */ }
  }
  next();
}

module.exports = optionalAuth;
