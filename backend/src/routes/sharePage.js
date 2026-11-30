// /listing/:id — Зарын дэлгэрэнгүй хуудас.
// listing.html файлыг уншаад <!--OG--> гэсэн газар Open Graph мета таг оруулна.
const fs = require('fs');
const path = require('path');
const pool = require('../db');

const TEMPLATE = path.join(__dirname, '..', '..', '..', 'frontend', 'listing.html');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = async function sharePage(req, res, next) {
  try {
    let html = fs.readFileSync(TEMPLATE, 'utf8');
    const r = await pool.query(
      "SELECT * FROM listings WHERE id = $1 AND status <> 'hidden'",
      [Number(req.params.id) || 0]
    );
    const l = r.rows[0];
    if (l) {
      const title = `${l.type === 'lost' ? 'АЛДСАН' : 'ОЛДСОН'}: ${l.species}${l.color ? ', ' + l.color : ''} — ${l.location}`;
      const url = `${process.env.APP_URL}/listing/${l.id}`;
      const meta = [
        `<meta property="og:type" content="article">`,
        `<meta property="og:title" content="${esc(title)}">`,
        `<meta property="og:description" content="${esc((l.description || l.features || '').slice(0, 200))}">`,
        `<meta property="og:url" content="${esc(url)}">`,
        l.photo ? `<meta property="og:image" content="${esc(process.env.APP_URL + l.photo)}">` : '',
      ].join('\n  ');
      html = html.replace('<!--OG-->', meta).replace('<title>Зар — PetApp</title>', `<title>${esc(title)} — PetApp</title>`);
    }
    res.type('html').send(html);
  } catch (err) {
    next(err);
  }
};
