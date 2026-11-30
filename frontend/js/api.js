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
  if (!res.ok) throw new Error(data.error || 'Алдаа гарлаа.');
  return data;
}

// Маягтын доорх мэдэгдлийг харуулах (type: 'error' эсвэл 'success')
function showMessage(el, text, type = 'error') {
  el.textContent = text;
  el.className = 'message ' + type;
}

// Зөвхөн нэвтэрсэн хэрэглэгч орох хуудсанд дуудна
function requireLogin() {
  if (!Auth.isLoggedIn()) location.href = '/login.html';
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
