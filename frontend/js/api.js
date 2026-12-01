// =====================================================================
// API-тай харилцах туслах функцууд. Бүх хуудас үүнийг ашиглана.
// Нэвтэрсний дараах JWT токеныг localStorage-д хадгална.
// =====================================================================

const Auth = {
  getToken() { return localStorage.getItem('token'); },
  getUser() {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  },
  save(token, user) {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
  },
  logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  },
  isLoggedIn() { return !!localStorage.getItem('token'); },
};

// api('/api/users/me')                     -> GET
// api('/api/auth/login', 'POST', {...})    -> POST JSON
// Алдаа гарвал серверээс ирсэн мэдэгдэлтэй Error шиднэ.
async function api(url, method = 'GET', body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = Auth.getToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;

  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));

  // Токен хүчингүй болсон бол гарч, нэвтрэх хуудас руу шилжүүлнэ (NFR-20)
  if (res.status === 401 && token) {
    Auth.logout();
    location.href = '/login.html';
  }
  if (!res.ok) {
    const err = new Error(data.error || 'Алдаа гарлаа.');
    err.status = res.status; // HTTP төлөв (400, 409 ...)
    err.data = data;         // серверийн бүх хариу (жишээ нь алдаатай талбар: data.field)
    throw err;
  }
  return data;
}

// Маягтын доорх мэдэгдлийг харуулах (type: 'error' эсвэл 'success')
function showMessage(el, text, type = 'error') {
  el.textContent = text;
  el.className = 'message ' + type;
}

// Зөвхөн нэвтэрсэн хэрэглэгч орох хуудсанд дуудна.
// Нэвтэрсний дараа яг энэ хуудас руу буцаахын тулд ?next= дамжуулна.
function requireLogin() {
  if (!Auth.isLoggedIn()) {
    location.href = '/login.html?next=' + encodeURIComponent(location.pathname + location.search);
  }
}

// Нэвтрэх/бүртгүүлсний дараа очих хаяг. Зөвхөн ЭНЭ сайтын хаягийг зөвшөөрнө
// ("//evil.com" гэх мэт гадны сайт руу шилжүүлэхээс хамгаална — open redirect).
function nextUrl() {
  const next = new URLSearchParams(location.search).get('next') || '';
  return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/';
}

// ----- Оролтын шалгалт (сервер дээрхтэй ижил дүрэм, NFR-28) -----
function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function isValidPhone(value) {
  return /^[0-9+\-\s]{6,20}$/.test(value);
}
// Нууц үг: 8+ тэмдэгт, дор хаяж нэг үсэг, нэг тоо (NFR-19)
function isStrongPassword(value) {
  return value.length >= 8 && /[A-Za-zА-Яа-яӨөҮүЁё]/.test(value) && /[0-9]/.test(value);
}

// Зурагтай маягт (multipart/form-data) илгээх. FormData объект дамжуулна.
async function apiForm(url, method, formData) {
  const headers = {};
  const token = Auth.getToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(url, { method, headers, body: formData });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) {
    Auth.logout();
    location.href = '/login.html';
  }
  if (!res.ok) throw new Error(data.error || 'Алдаа гарлаа.');
  return data;
}

// ----- Монгол нэршлүүд (бүх хуудсанд ашиглана) -----
const LABELS = {
  type: { lost: 'Алдсан', found: 'Олдсон' },
  status: { active: 'Идэвхтэй', found: 'Олдсон', returned: 'Эзэндээ буцсан', closed: 'Хаагдсан', hidden: 'Нуугдсан (админ)' },
  // 2-р шат: амьтны профайл, вакцин/туулга
  gender: { male: 'Эр', female: 'Эм', unknown: 'Тодорхойгүй' },
  record: { vaccine: 'Вакцин', deworming: 'Туулга' },
  // 3-р шат: үйлчилгээний газрын ангилал
  category: { clinic: 'Мал эмнэлэг', grooming: 'Салон', boarding: 'Өдөр өнжүүлэх', shop: 'Дэлгүүр' },
};
const CATEGORY_ICON = { clinic: '🏥', grooming: '✂️', boarding: '🏠', shop: '🛒' };
// 4-р шат: зөвлөгөөний сэдэв
const TOPICS = {
  care: { label: 'Арчилгаа', icon: '🧼' },
  vaccine: { label: 'Вакцин', icon: '💉' },
  deworming: { label: 'Туулга', icon: '🐛' },
  nutrition: { label: 'Хооллолт', icon: '🍖' },
  training: { label: 'Сургалт', icon: '🎾' },
  safety: { label: 'Аюулгүй байдал', icon: '🛟' },
};
const SPECIES = ['Нохой', 'Муур', 'Шувуу', 'Туулай', 'Мэрэгч', 'Бусад'];

// "2026-11-30T00:00:00.000Z" -> "2026-11-30"
function formatDate(value) {
  return value ? String(value).slice(0, 10) : '';
}

// Хөтчийн орон нутгийн цагаар өнөөдрийн огноо "YYYY-MM-DD".
// (toISOString() нь UTC тул Монголд өглөө 8-аас өмнө өчигдөр гэж гарна.)
function todayLocal() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Төрсөн огнооноос нас тооцох: "3 нас 2 сар", "5 сар" гэх мэт
function petAge(birthDate) {
  if (!birthDate) return '';
  const b = new Date(birthDate + 'T00:00:00');
  const now = new Date();
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months -= 1;
  if (months < 1) return '1 сар хүрээгүй';
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y ? y + ' нас' : '', m ? m + ' сар' : ''].filter(Boolean).join(' ');
}

// Дараагийн хугацаа хүртэлх хоногоос (days_left) өнгөт шошго үүсгэнэ (UC-05.4)
//   хэтэрсэн → улаан, 7 хоногт → шар, бусад → ногоон
function dueBadge(daysLeft) {
  if (daysLeft === null || daysLeft === undefined) return '';
  if (daysLeft < 0) return `<span class="tag tag-overdue">${-daysLeft} хоног хэтэрсэн</span>`;
  if (daysLeft === 0) return '<span class="tag tag-soon">Өнөөдөр</span>';
  if (daysLeft <= 7) return `<span class="tag tag-soon">${daysLeft} хоног үлдсэн</span>`;
  return `<span class="tag tag-ok">${daysLeft} хоног үлдсэн</span>`;
}

// Үнэлгээг одоор харуулах: 4.3 → "★★★★☆". Бүхэл од л зурна.
// 4.75-аас дээш бол 5 од — 4.5-ыг 5 од гэж хөөргөхгүйн тулд энгийн бөөрөнхийлөлт ашиглаагүй.
function stars(rating) {
  const n = Math.min(5, Math.floor((Number(rating) || 0) + 0.25));
  return '<span class="stars" aria-label="' + n + ' од">' + '★'.repeat(n) + '☆'.repeat(5 - n) + '</span>';
}

// Үнийг мянгатын тусгаарлагчтай: 25000 → "25,000₮"
function formatPrice(value) {
  return Number(value).toLocaleString('en-US') + '₮';
}

// Зай: 0.4 → "400 м", 3.2 → "3.2 км"
function formatDistance(km) {
  if (km === null || km === undefined) return '';
  return km < 1 ? Math.round(km * 1000) + ' м' : km.toFixed(1) + ' км';
}

// Нийтлэлийн энгийн текстийг HTML болгох (UC-03).
//   "## Гарчиг" → <h3>,  "- зүйл" → <ul><li>,  хоосон мөрөөр тусгаарласан хэсэг → <p>
// ЭХЛЭЭД escapeHtml хийдэг тул текст дотор <script> гэх мэт байсан ч ажиллахгүй (XSS-ээс хамгаална).
function renderArticle(text) {
  // \r?\n — Windows дээр бичсэн текст "\r\n" мөр шилжилттэй байж болно
  return String(text).trim().split(/\r?\n\s*\r?\n/).map((block) => {
    const lines = block.trim().split(/\r?\n/);
    if (lines[0].startsWith('## ')) {
      // Гарчгийн доор шууд жагсаалт/текст үргэлжилж болно
      const rest = lines.slice(1).join('\n');
      return `<h3>${escapeHtml(lines[0].slice(3))}</h3>` + (rest ? renderArticle(rest) : '');
    }
    if (lines.every((l) => l.startsWith('- '))) {
      return '<ul>' + lines.map((l) => `<li>${escapeHtml(l.slice(2))}</li>`).join('') + '</ul>';
    }
    return `<p>${lines.map(escapeHtml).join('<br>')}</p>`;
  }).join('');
}

// Нийтлэлийн зохиогчийн мөр: "Д. Энхжин ✔ Баталгаажсан малын эмч · Сарвуу мал эмнэлэг"
// author = { name, expert, clinic, clinic_id } (сервер /api/articles-аас)
function authorLine(author) {
  if (!author) return '';
  const clinic = author.clinic
    ? ` · ${author.clinic_id ? `<a href="/service.html?id=${author.clinic_id}">${escapeHtml(author.clinic)}</a>` : escapeHtml(author.clinic)}`
    : '';
  return `<span class="author-line">✍ ${escapeHtml(author.name)}${author.expert ? ' <span class="badge-expert" title="Админ үнэмлэх, дипломыг шалгаж баталгаажуулсан">✔ Баталгаажсан малын эмч</span>' : ''}${clinic}</span>`;
}
