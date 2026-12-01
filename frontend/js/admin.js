// =====================================================================
// Админ хэсэг (UC-08) — үндсэн файл
//   - Хэсэг (таб) солих: хаягийн #hash-аар (#reports, #users ...)
//   - Хянах самбар, мэдээлэл, хэрэглэгч, үйлдлийн түүх
// Газар/үнэ → admin-providers.js, нийтлэл/дүрэм → admin-articles.js
// Эрхийг сервер шалгадаг (requireAdmin). Энд зөвхөн хэрэглэгчийн тав тухад шалгана.
// =====================================================================
requireLogin();
if (Auth.getUser() && Auth.getUser().role !== 'admin') location.href = '/';

const msg = document.getElementById('msg');

// ----- Хэсгүүдийн бүртгэл -----
// Файл бүр Admin.register('нэр', ачаалах функц) гэж өөрийн хэсгийг бүртгэнэ.
const Admin = {
  sections: {},
  register(name, load) { this.sections[name] = load; },
};

// Хаягийн #hash-аас хэсгийг нээх
function openSection() {
  const name = Admin.sections[location.hash.slice(1)] ? location.hash.slice(1) : 'dashboard';
  document.querySelectorAll('.admin-section').forEach((s) => s.classList.toggle('hidden', s.id !== 'sec-' + name));
  document.querySelectorAll('#admin-tabs .tab').forEach((t) => t.classList.toggle('active', t.getAttribute('href') === '#' + name));
  msg.className = 'message';
  Admin.sections[name]().catch((err) => showMessage(msg, err.message));
}
window.addEventListener('hashchange', openSection);
// Бусад admin-*.js файлууд бүртгэгдсэний дараа эхлүүлнэ
document.addEventListener('DOMContentLoaded', openSection);

// Хуудаслалтын товчнууд (хэд хэдэн хэсэгт ашиглана)
function pagerHtml(page, pages) {
  if (pages <= 1) return '';
  return `
    <button class="btn btn-outline btn-small" ${page <= 1 ? 'disabled' : ''} data-go="${page - 1}">← Өмнөх</button>
    <span>${page} / ${pages}</span>
    <button class="btn btn-outline btn-small" ${page >= pages ? 'disabled' : ''} data-go="${page + 1}">Дараах →</button>`;
}

// Огноо + цаг: "2026-11-30 14:05"
function formatDateTime(value) {
  if (!value) return '';
  const d = new Date(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Шинээр нээлттэй мэдээллийн тоог таб дээр харуулах
function setReportBadge(n) {
  const b = document.getElementById('reports-badge');
  b.textContent = n;
  b.classList.toggle('hidden', !n);
}

// =====================================================================
// 1. Хянах самбар
// =====================================================================
Admin.register('dashboard', async () => {
  const s = await api('/api/admin/stats');
  setReportBadge(s.open_reports);
  setBadge('orgs-badge', s.pending_orgs);
  setBadge('experts-badge', s.pending_experts);
  // [тоо, нэр, дарахад очих хэсэг, анхааруулах эсэх]
  const tiles = [
    [s.open_reports, 'Нээлттэй мэдээлэл', '#reports', s.open_reports > 0],
    [s.pending_orgs, 'Байгууллагын хүсэлт', '#orgs', s.pending_orgs > 0],
    [s.users, 'Хэрэглэгч', '#users'],
    [s.new_users_week, 'Энэ 7 хоногт бүртгүүлсэн', '#users'],
    [s.inactive_users, 'Идэвхгүй бүртгэл', '#users'],
    [s.active_listings, 'Идэвхтэй зар', '/listings.html'],
    [s.returned_listings, 'Эзэндээ буцсан амьтан', null],
    [s.hidden_listings, 'Нуусан зар', '#reports'],
    [s.pets, 'Бүртгэлтэй амьтан', null],
    [s.providers, 'Үйлчилгээний газар', '#providers'],
    [s.reviews, 'Сэтгэгдэл', null],
    [s.articles, 'Нийтлэл', '#articles'],
    [s.pending_articles, 'Шалгах нийтлэл', '#articles', s.pending_articles > 0],
    [s.pending_experts, 'Мэргэжилтний хүсэлт', '#experts', s.pending_experts > 0],
    [s.experts, 'Баталгаажсан малын эмч', '#experts'],
    [s.failed_emails, 'Илгээгдээгүй сануулга имэйл', null, s.failed_emails > 0],
  ];
  document.getElementById('stats').innerHTML = tiles.map(([n, label, href, warn]) => {
    const inner = `<div class="stat-number">${n}</div><div class="meta">${label}</div>`;
    return href
      ? `<a class="card stat ${warn ? 'warn' : ''}" href="${href}">${inner}</a>`
      : `<div class="card stat ${warn ? 'warn' : ''}">${inner}</div>`;
  }).join('');
});

// =====================================================================
// 2. Зохисгүй контентын мэдээлэл
// =====================================================================
let reportStatus = 'open';

// Мэдээлсэн контентын товч (зар эсвэл сэтгэгдэл)
function reportTarget(r) {
  if (r.target_type === 'listing') {
    if (!r.l_species) return '<span class="meta">Зар устгагдсан</span>';
    return `
      <div><b>Зар:</b> <a href="/listing/${r.target_id}" target="_blank">${escapeHtml(r.l_species)}${r.l_color ? ', ' + escapeHtml(r.l_color) : ''} — ${escapeHtml(r.l_location)}</a>
        <span class="tag tag-status">${LABELS.status[r.l_status] || r.l_status}</span></div>
      <div class="meta">Нийтэлсэн: ${escapeHtml(r.l_author)}</div>
      ${r.l_description ? `<div class="quote">${escapeHtml(r.l_description.slice(0, 300))}</div>` : ''}`;
  }
  if (!r.rv_comment) return '<span class="meta">Сэтгэгдэл устгагдсан</span>';
  return `
    <div><b>Сэтгэгдэл:</b> <a href="/service.html?id=${r.rv_provider_id}" target="_blank">${escapeHtml(r.rv_provider)}</a>
      ${r.rv_status === 'hidden' ? '<span class="tag tag-status">Нуусан</span>' : ''}</div>
    <div class="meta">${stars(r.rv_rating)} · ${escapeHtml(r.rv_author)}</div>
    <div class="quote">${escapeHtml(r.rv_comment)}</div>`;
}

async function loadReports() {
  const box = document.getElementById('report-list');

  // "Нуусан контент" — сэргээх боломжтой жагсаалт
  if (reportStatus === 'hidden') {
    const h = await api('/api/admin/hidden');
    const rows = [
      ...h.listings.map((l) => `
        <div class="card report">
          <div><b>Зар:</b> <a href="/listing/${l.id}" target="_blank">${escapeHtml(l.species)}${l.color ? ', ' + escapeHtml(l.color) : ''} — ${escapeHtml(l.location)}</a></div>
          <div class="meta">${escapeHtml(l.author)} · ${formatDate(l.created_at)}</div>
          <div class="actions"><button class="btn btn-outline btn-small" data-restore="listing" data-id="${l.id}">↩ Сэргээх</button></div>
        </div>`),
      ...h.reviews.map((r) => `
        <div class="card report">
          <div><b>Сэтгэгдэл:</b> <a href="/service.html?id=${r.provider_id}" target="_blank">${escapeHtml(r.provider)}</a></div>
          <div class="meta">${stars(r.rating)} · ${escapeHtml(r.author)}</div>
          <div class="quote">${escapeHtml(r.comment)}</div>
          <div class="actions"><button class="btn btn-outline btn-small" data-restore="review" data-id="${r.id}">↩ Сэргээх</button></div>
        </div>`),
    ];
    box.innerHTML = rows.length ? rows.join('') : '<p class="empty">Нуусан контент алга.</p>';
    return;
  }

  const items = await api('/api/admin/reports?status=' + reportStatus);
  if (reportStatus === 'open') setReportBadge(items.length);
  box.innerHTML = items.length
    ? items.map((r) => `
        <div class="card report">
          <div class="report-head">
            <span class="tag ${r.target_type === 'listing' ? 'tag-lost' : 'tag-soon'}">${r.target_type === 'listing' ? 'Зар' : 'Сэтгэгдэл'}</span>
            ${r.report_count > 1 ? `<span class="tag tag-overdue">${r.report_count} удаа мэдээлсэн</span>` : ''}
            <span class="meta">${formatDateTime(r.created_at)} · ${escapeHtml(r.reporter_name)}</span>
          </div>
          <p><b>Шалтгаан:</b> ${escapeHtml(r.reason)}</p>
          ${reportTarget(r)}
          ${r.status === 'open' ? `
            <div class="actions">
              <button class="btn btn-danger btn-small" data-act="hide" data-id="${r.id}">🚫 Нуух</button>
              <button class="btn btn-outline btn-small" data-act="dismiss" data-id="${r.id}">✓ Зөрчилгүй</button>
            </div>` : ''}
        </div>`).join('')
    : `<p class="empty">${reportStatus === 'open' ? 'Шийдвэрлэх мэдээлэл алга. 👍' : 'Хаагдсан мэдээлэл алга.'}</p>`;
}
Admin.register('reports', loadReports);

document.getElementById('report-filter').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  document.querySelectorAll('#report-filter .tab').forEach((t) => t.classList.toggle('active', t === tab));
  reportStatus = tab.dataset.status;
  loadReports().catch((err) => showMessage(msg, err.message));
});

// Мэдээллийг шийдвэрлэх / нуусан контентыг сэргээх
document.getElementById('report-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  try {
    if (btn.dataset.act) {
      const hide = btn.dataset.act === 'hide';
      if (hide && !confirm('Энэ контентыг нуух уу? Бусад хэрэглэгчдэд харагдахаа болино.')) return;
      const data = await api('/api/admin/reports/' + btn.dataset.id, 'PATCH', { action: btn.dataset.act });
      showMessage(msg, data.message, 'success');
    } else if (btn.dataset.restore) {
      const note = btn.dataset.restore === 'listing' ? ' Зар "Идэвхтэй" төлөвтэй болно.' : '';
      if (!confirm('Сэргээх үү?' + note)) return;
      const data = await api(`/api/admin/content/${btn.dataset.restore}/${btn.dataset.id}`, 'PATCH', { hidden: false });
      showMessage(msg, data.message, 'success');
    } else {
      return;
    }
    await loadReports();
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// =====================================================================
// 3. Хэрэглэгч
// =====================================================================
const userState = { q: '', status: '', page: 1 };

async function loadUsers() {
  const p = new URLSearchParams({ page: userState.page });
  if (userState.q) p.set('q', userState.q);
  if (userState.status) p.set('status', userState.status);
  const data = await api('/api/admin/users?' + p);
  const me = Auth.getUser();

  document.getElementById('user-table').innerHTML = `
    <thead><tr><th>Нэр</th><th>Имэйл / утас</th><th>Бүртгүүлсэн</th><th>Зар</th><th>Амьтан</th><th>Сэтгэгдэл</th><th>Мэдээлэл</th><th>Төлөв</th><th></th></tr></thead>
    <tbody>
      ${data.items.map((u) => `
        <tr class="${u.is_active ? '' : 'old'}">
          <td>${escapeHtml(u.name)} ${{ admin: '<span class="tag tag-status">админ</span>', expert: '<span class="badge-expert">малын эмч</span>', org: '<span class="tag tag-status">байгууллага</span>' }[u.role] || ''}</td>
          <td>${escapeHtml(u.email)}<div class="meta">${escapeHtml(u.phone || '')}</div></td>
          <td>${formatDate(u.created_at)}</td>
          <td>${u.listing_count}</td>
          <td>${u.pet_count}</td>
          <td>${u.review_count}</td>
          <td>${u.reported_count ? `<span class="tag tag-overdue">${u.reported_count}</span>` : '0'}</td>
          <td>${u.is_active ? '<span class="tag tag-ok">Идэвхтэй</span>' : '<span class="tag tag-overdue">Идэвхгүй</span>'}</td>
          <td>${u.role === 'admin' || (me && me.id === u.id) ? '' : u.is_active
            ? `<button class="link-btn danger" data-user="${u.id}" data-active="false">Идэвхгүй болгох</button>`
            : `<button class="link-btn" data-user="${u.id}" data-active="true">Сэргээх</button>`}</td>
        </tr>`).join('') || '<tr><td colspan="9" class="meta">Хэрэглэгч олдсонгүй.</td></tr>'}
    </tbody>`;
  document.getElementById('user-pager').innerHTML = pagerHtml(data.page, data.pages);
}
Admin.register('users', loadUsers);

let userTimer;
document.getElementById('user-q').addEventListener('input', (e) => {
  clearTimeout(userTimer);
  userTimer = setTimeout(() => { userState.q = e.target.value.trim(); userState.page = 1; loadUsers(); }, 400);
});
document.getElementById('user-status').addEventListener('change', (e) => {
  userState.status = e.target.value; userState.page = 1; loadUsers();
});
document.getElementById('user-pager').addEventListener('click', (e) => {
  if (e.target.dataset.go) { userState.page = Number(e.target.dataset.go); loadUsers(); }
});
document.getElementById('user-table').addEventListener('click', async (e) => {
  const id = e.target.dataset.user;
  if (!id) return;
  const active = e.target.dataset.active === 'true';
  if (!active && !confirm('Энэ хэрэглэгч нэвтэрч чадахгүй болно. Үргэлжлүүлэх үү?')) return;
  try {
    await api('/api/admin/users/' + id, 'PATCH', { is_active: active });
    showMessage(msg, active ? 'Бүртгэлийг сэргээлээ.' : 'Бүртгэлийг идэвхгүй болголоо.', 'success');
    await loadUsers();
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// =====================================================================
// 7. Үйлдлийн түүх
// =====================================================================

// Серверийн action кодыг монгол тайлбар болгох. target_id-аар холбоос үүсгэнэ.
const AUDIT_LABELS = {
  'listing.hide': ['Зар нуусан', (id) => `/listing/${id}`],
  'listing.restore': ['Зар сэргээсэн', (id) => `/listing/${id}`],
  'review.hide': ['Сэтгэгдэл нуусан'],
  'review.restore': ['Сэтгэгдэл сэргээсэн'],
  'report.hide': ['Мэдээллийг шийдвэрлэсэн (нуусан)'],
  'report.dismiss': ['Мэдээллийг зөрчилгүй гэж хаасан'],
  'user.deactivate': ['Хэрэглэгчийг идэвхгүй болгосон'],
  'user.activate': ['Хэрэглэгчийг сэргээсэн'],
  'provider.create': ['Газар нэмсэн', (id) => `/service.html?id=${id}`],
  'provider.update': ['Газар засварласан', (id) => `/service.html?id=${id}`],
  'provider.delete': ['Газар устгасан'],
  'provider.approve': ['Байгууллагын бүртгэл зөвшөөрсөн', (id) => `/service.html?id=${id}`],
  'provider.reject': ['Байгууллагын бүртгэл татгалзсан'],
  'claim.approve': ['"Энэ миний байгууллага" зөвшөөрсөн'],
  'claim.reject': ['"Энэ миний байгууллага" татгалзсан'],
  'price.create': ['Үнэ нэмсэн'],
  'price.update': ['Үнэ засварласан'],
  'price.delete': ['Үнэ устгасан'],
  'article.create': ['Нийтлэл нэмсэн', (id) => `/article.html?id=${id}`],
  'article.update': ['Нийтлэл засварласан', (id) => `/article.html?id=${id}`],
  'article.delete': ['Нийтлэл устгасан'],
  'rule.create': ['Вакцины дүрэм нэмсэн'],
  'rule.update': ['Вакцины дүрэм засварласан'],
  'rule.delete': ['Вакцины дүрэм устгасан'],
  'expert.approve': ['Мэргэжилтэн баталгаажуулсан'],
  'expert.reject': ['Мэргэжилтний хүсэлт татгалзсан'],
  'expert.revoke': ['Мэргэжилтний эрх цуцалсан'],
  'article.approve': ['Мэргэжилтний нийтлэл нийтэлсэн', (id) => `/article.html?id=${id}`],
  'article.reject': ['Мэргэжилтний нийтлэлийг буцаасан'],
};
let auditPage = 1;

async function loadAudit() {
  const data = await api('/api/admin/audit?page=' + auditPage);
  document.getElementById('audit-table').innerHTML = `
    <thead><tr><th>Огноо</th><th>Админ</th><th>Үйлдэл</th><th>ID</th></tr></thead>
    <tbody>
      ${data.items.map((a) => {
        const [label, link] = AUDIT_LABELS[a.action] || [a.action];
        const target = a.target_id == null ? '' : link
          ? `<a href="${link(a.target_id)}" target="_blank">#${a.target_id}</a>` : '#' + a.target_id;
        return `<tr><td>${formatDateTime(a.created_at)}</td><td>${escapeHtml(a.admin_name)}</td><td>${escapeHtml(label)}</td><td>${target}</td></tr>`;
      }).join('') || '<tr><td colspan="4" class="meta">Үйлдэл бүртгэгдээгүй байна.</td></tr>'}
    </tbody>`;
  document.getElementById('audit-pager').innerHTML = pagerHtml(data.page, data.pages);
}
Admin.register('audit', loadAudit);
document.getElementById('audit-pager').addEventListener('click', (e) => {
  if (e.target.dataset.go) { auditPage = Number(e.target.dataset.go); loadAudit(); }
});

// =====================================================================
// Байгууллагын хүсэлт: шинэ бүртгэл болон "Энэ миний байгууллага"
// =====================================================================
function setBadge(id, n) {
  const b = document.getElementById(id);
  b.textContent = n;
  b.classList.toggle('hidden', !n);
}

// Шалгах мэдээлэл (бүртгэлийн дугаар, тусгай зөвшөөрөл, хүсэлт гаргагч)
function checkInfo(reg, license, name, email, phone, contact) {
  return `
    <dl class="info check-info">
      <dt>Улсын бүртгэлийн дугаар</dt><dd><b>${escapeHtml(reg)}</b></dd>
      <dt>Тусгай зөвшөөрөл</dt><dd>${license ? escapeHtml(license) : '<span class="meta">оруулаагүй</span>'}</dd>
      <dt>Хүсэлт гаргасан бүртгэл</dt><dd>${escapeHtml(name)} · ${escapeHtml(email)}${phone ? ' · ' + escapeHtml(phone) : ''}</dd>
      <dt>Хариуцах хүн</dt><dd>${contact ? escapeHtml(contact) : '<span class="meta">оруулаагүй</span>'}</dd>
    </dl>`;
}

async function loadOrgs() {
  const { providers, claims } = await api('/api/admin/org-requests');
  setBadge('orgs-badge', providers.length + claims.length);
  const cards = [
    ...providers.map((p) => `
      <div class="card report">
        <div class="report-head">
          <span class="tag tag-soon">Шинэ бүртгэл</span>
          <span class="meta">${formatDateTime(p.updated_at)}</span>
        </div>
        ${p.photo ? `<img class="provider-thumb" src="${escapeHtml(p.photo)}" alt="" style="max-width:260px">` : ''}
        <h3 style="margin:6px 0">${CATEGORY_ICON[p.category] || ''} ${escapeHtml(p.name)}</h3>
        <div class="meta">${escapeHtml(p.address)} · ☎ ${escapeHtml(p.phone || '—')} · ${escapeHtml(p.work_hours || '')}</div>
        ${p.description ? `<div class="quote">${escapeHtml(p.description)}</div>` : ''}
        ${checkInfo(p.registration_no, p.license_no, p.owner_name, p.owner_email, p.owner_phone, p.contact_name)}
        <div class="actions">
          <button class="btn btn-small" data-kind="provider" data-act="approve" data-id="${p.id}">✔ Баталгаажуулах</button>
          <button class="btn btn-danger btn-small" data-kind="provider" data-act="reject" data-id="${p.id}">✖ Татгалзах</button>
        </div>
      </div>`),
    ...claims.map((c) => `
      <div class="card report">
        <div class="report-head">
          <span class="tag tag-lost">"Энэ миний байгууллага"</span>
          <span class="meta">${formatDateTime(c.created_at)}</span>
        </div>
        <h3 style="margin:6px 0"><a href="/service.html?id=${c.provider_id}" target="_blank">${escapeHtml(c.provider_name)}</a></h3>
        <div class="meta">${escapeHtml(c.address)} · Сайт дээрх утас: ${escapeHtml(c.provider_phone || '—')}</div>
        ${c.note ? `<div class="quote">${escapeHtml(c.note)}</div>` : ''}
        ${checkInfo(c.registration_no, c.license_no, c.user_name, c.user_email, c.user_phone, c.contact_name)}
        <p class="hint meta">Зөвлөмж: сайт дээрх утсаар залгаж хүсэлт гаргагч үнэхээр тэнд ажилладаг эсэхийг лавлана уу.</p>
        <div class="actions">
          <button class="btn btn-small" data-kind="claim" data-act="approve" data-id="${c.id}">✔ Эзэмшлийг баталгаажуулах</button>
          <button class="btn btn-danger btn-small" data-kind="claim" data-act="reject" data-id="${c.id}">✖ Татгалзах</button>
        </div>
      </div>`),
  ];
  document.getElementById('org-list').innerHTML = cards.length ? cards.join('') : '<p class="empty">Шийдвэрлэх хүсэлт алга. 👍</p>';
}
Admin.register('orgs', loadOrgs);

document.getElementById('org-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const { kind, act, id } = btn.dataset;
  let reason = '';
  if (act === 'reject') {
    reason = prompt('Татгалзах шалтгаан (хүсэлт гаргагчид имэйлээр очно):');
    if (!reason || reason.trim().length < 3) return;
  } else if (!confirm('Баталгаажуулах уу? Нийтэд "✔ Баталгаажсан" тэмдэгтэй харагдана.')) {
    return;
  }
  const url = kind === 'provider' ? `/api/admin/providers/${id}/review` : `/api/admin/claims/${id}`;
  try {
    const data = await api(url, 'PATCH', { action: act, reason: reason.trim() });
    showMessage(msg, data.message, 'success');
    await loadOrgs();
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// =====================================================================
// Мэргэжилтэн (малын эмч)
// =====================================================================
let expertView = 'pending';

// Бичиг баримтын зураг: <img> таг Authorization толгой илгээж чаддаггүй тул
// fetch-ээр токентой татаж, blob холбоос болгоно (CSP: img-src blob: зөвшөөрсөн)
async function loadDocument(img) {
  const res = await fetch(`/api/admin/expert-requests/${img.dataset.doc}/document`, {
    headers: { Authorization: 'Bearer ' + Auth.getToken() },
  });
  if (res.ok) img.src = URL.createObjectURL(await res.blob());
  else img.alt = 'Зураг ачаалж чадсангүй';
}

async function loadExperts() {
  const box = document.getElementById('expert-list');
  if (expertView === 'experts') {
    const items = await api('/api/admin/experts');
    box.innerHTML = items.length
      ? `<div class="table-wrap card" style="padding:0"><table class="records admin-table">
          <thead><tr><th>Нэр</th><th>Эмнэлэг</th><th>Баталгаажсан</th><th>Нийтлэл</th><th></th></tr></thead>
          <tbody>${items.map((x) => `
            <tr>
              <td>${escapeHtml(x.name)}<div class="meta">${escapeHtml(x.email)}</div></td>
              <td>${escapeHtml(x.expert_clinic || '—')}</td>
              <td>${formatDate(x.expert_verified_at)}</td>
              <td>${x.article_count}</td>
              <td><button class="link-btn danger" data-revoke="${x.id}">Эрх цуцлах</button></td>
            </tr>`).join('')}</tbody></table></div>`
      : '<p class="empty">Мэргэжилтэн алга.</p>';
    return;
  }

  const status = expertView === 'decided' ? 'approved' : 'pending';
  let items = await api('/api/admin/expert-requests?status=' + status);
  if (expertView === 'decided') items = items.concat(await api('/api/admin/expert-requests?status=rejected'));
  if (expertView === 'pending') setBadge('experts-badge', items.length);

  box.innerHTML = items.length ? items.map((r) => `
    <div class="card report">
      <div class="report-head">
        <span class="meta">${formatDateTime(r.created_at)}</span>
        ${r.endorsed_at ? '<span class="tag tag-ok">✔ Эмнэлэг "манай ажилтан" гэж баталсан</span>' : ''}
        ${r.status !== 'pending' ? `<span class="tag ${r.status === 'approved' ? 'tag-ok' : 'tag-overdue'}">${r.status === 'approved' ? 'Зөвшөөрсөн' : 'Татгалзсан'}</span>` : ''}
      </div>
      <div class="expert-req">
        <img class="doc-thumb" data-doc="${r.id}" alt="Үнэмлэх / диплом">
        <div>
          <h3 style="margin:0 0 6px">${escapeHtml(r.user_name)}</h3>
          <dl class="info check-info">
            <dt>Үнэмлэх / дипломын дугаар</dt><dd><b>${escapeHtml(r.license_no)}</b></dd>
            <dt>Ажилладаг эмнэлэг</dt><dd>${r.provider_id
              ? `<a href="/service.html?id=${r.provider_id}" target="_blank">${escapeHtml(r.provider_name)}</a>${r.provider_verified ? ' <span class="badge-verified">✔</span>' : ''} · ☎ ${escapeHtml(r.provider_phone || '—')}`
              : escapeHtml(r.clinic_name) + ' <span class="meta">(сайтад бүртгэлгүй)</span>'}</dd>
            <dt>Холбоо барих</dt><dd>${escapeHtml(r.user_email)}${r.user_phone ? ' · ' + escapeHtml(r.user_phone) : ''}</dd>
          </dl>
          ${r.note ? `<div class="quote">${escapeHtml(r.note)}</div>` : ''}
          ${r.review_note ? `<p class="meta">Шалтгаан: ${escapeHtml(r.review_note)}</p>` : ''}
          ${r.status === 'pending' ? `
            <div class="actions">
              <button class="btn btn-small" data-expert="${r.id}" data-act="approve">✔ Баталгаажуулах</button>
              <button class="btn btn-danger btn-small" data-expert="${r.id}" data-act="reject">✖ Татгалзах</button>
            </div>` : ''}
        </div>
      </div>
    </div>`).join('') : `<p class="empty">${expertView === 'pending' ? 'Шийдвэрлэх хүсэлт алга. 👍' : 'Алга.'}</p>`;
  box.querySelectorAll('img[data-doc]').forEach(loadDocument);
}
Admin.register('experts', loadExperts);

document.getElementById('expert-filter').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  document.querySelectorAll('#expert-filter .tab').forEach((t) => t.classList.toggle('active', t === tab));
  expertView = tab.dataset.view;
  loadExperts().catch((err) => showMessage(msg, err.message));
});

document.getElementById('expert-list').addEventListener('click', async (e) => {
  const t = e.target;
  try {
    if (t.dataset.expert) {
      let reason = '';
      if (t.dataset.act === 'reject') {
        reason = prompt('Татгалзах шалтгаан (хүсэлт гаргагчид имэйлээр очно):');
        if (!reason || reason.trim().length < 3) return;
      } else if (!confirm('Энэ хэрэглэгчийг мэргэжилтэн болгох уу? Нийтлэл бичих эрхтэй болно.')) {
        return;
      }
      const data = await api('/api/admin/expert-requests/' + t.dataset.expert, 'PATCH', { action: t.dataset.act, reason: reason.trim() });
      showMessage(msg, data.message, 'success');
    } else if (t.dataset.revoke) {
      const reason = prompt('Эрх цуцлах шалтгаан:');
      if (!reason || reason.trim().length < 3) return;
      const data = await api(`/api/admin/experts/${t.dataset.revoke}/revoke`, 'POST', { reason: reason.trim() });
      showMessage(msg, data.message, 'success');
    } else if (t.classList.contains('doc-thumb') && t.src) {
      window.open(t.src, '_blank'); // томоор харах
      return;
    } else {
      return;
    }
    await loadExperts();
  } catch (err) {
    showMessage(msg, err.message);
  }
});
