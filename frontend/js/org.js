// =====================================================================
// "Миний байгууллага" — байгууллагын бүртгэлийн нэг урсгал (UC-02 өргөтгөл)
//
// Бүртгүүлсний дараа энд шууд ирнэ. Нэр, утас, төрөл бүртгэлээс автоматаар орно.
//   1) Систем танай нэр/утастай таарах эзэнгүй газрыг хайна → "Энэ танайх мөн үү?"
//        Тийм → эзэмших хүсэлт (хаяг, байршлыг дахин оруулахгүй)
//        Үгүй → тохиргоо: Хаяг, байршил → Баталгаажуулалт → Үйлчилгээ, үнэ → Илгээх
//   2) Хүлээгдэж буй / татгалзсан: төлөв, шалтгаан, засаад дахин илгээх
//   3) Баталгаажсан: статистик, сэтгэгдэл, мэдээлэл ба үнэ засах
// Маягтын агуулга (жишээ текст, санал болгох үйлчилгээ, тусгай зөвшөөрөл)
// байгууллагын төрлөөс хамаарна — доорх KIND тохиргоо.
// =====================================================================
requireLogin();
if (Auth.getUser() && Auth.getUser().role !== 'org') location.href = '/';

const msg = document.getElementById('msg');
const $ = (id) => document.getElementById(id);
const show = (id, on) => $(id).classList.toggle('hidden', !on);

// ----- Төрөл бүрийн тохиргоо -----
const KIND = {
  clinic: {
    title: 'Мал эмнэлгийн мэдээлэл',
    hours: 'Жишээ: Да-Ба 09:00-20:00, Бя 10:00-16:00  эсвэл  24 цаг',
    desc: 'Эмч нар, мэргэшил, үзүүлдэг үйлчилгээ, яаралтай тусламж авдаг эсэх...',
    license: true, // тусгай зөвшөөрөл заавал
    services: ['Үзлэг', 'Галзуугийн вакцин', 'Иж бүрэн вакцин (DHPPi)', 'Дотрын туулга', 'Гадрын туулга', 'Ариутгал (муур)', 'Ариутгал (нохой)', 'Яаралтай тусламж (шөнө)'],
  },
  grooming: {
    title: 'Салоны мэдээлэл',
    hours: 'Жишээ: Да-Ня 10:00-20:00 (урьдчилан цаг авна)',
    desc: 'Мастерууд, үйлчлэх амьтны төрөл, хэмжээ, ашигладаг бүтээгдэхүүн...',
    license: false,
    services: ['Үс засах (жижиг нохой)', 'Үс засах (том нохой)', 'Угаах, хатаах', 'Хумс авах', 'Муурны үс засах', 'Чих цэвэрлэх'],
  },
  boarding: {
    title: 'Өдөр өнжүүлэх газрын мэдээлэл',
    hours: 'Жишээ: Да-Ба 08:00-20:00',
    desc: 'Өдөрт хүлээн авах амьтны тоо, тоглоомын талбай, хооллолт, эздэд зураг илгээдэг эсэх...',
    license: false,
    services: ['Өдөр өнжүүлэх (нохой)', 'Өдөр өнжүүлэх (муур)', 'Цагаар өнжүүлэх', 'Сарын багц (нохой)'],
  },
  shop: {
    title: 'Дэлгүүрийн мэдээлэл',
    hours: 'Жишээ: Да-Ня 10:00-21:00',
    desc: 'Зардаг бүтээгдэхүүн, брэнд, хүргэлттэй эсэх...',
    license: false,
    services: ['Дотрын туулга', 'Гадрын туулга (дусал)', 'Нохойн хоол (1 кг)', 'Муурны хоол (1 кг)', 'Хүзүүвч', 'Тоглоом'],
  },
};
const kind = () => KIND[$('pv-category').value] || KIND.clinic;

let state = null;   // /api/org/me
let map = null;
let marker = null;
let point = null;   // { lat, lng }
let draft = [];     // тохиргооны үеийн үнүүд: [{ service_name, price }]

$('pv-category').innerHTML = Object.entries(LABELS.category)
  .map(([k, v]) => `<option value="${k}">${CATEGORY_ICON[k]} ${v}</option>`).join('');

// ===================================================================
// Ачаалах: төлөвөөс хамааран харуулах
// ===================================================================
async function load() {
  state = await api('/api/org/me');
  const p = state.provider;
  const claim = state.claim;
  ['setup-steps', 'match', 'claim', 'stats', 'provider-form', 'prices', 'public-link', 'search-instead', 'staff'].forEach((id) => show(id, false));
  renderStatus(null);

  if (!p) {
    if (claim && claim.status === 'pending') {
      renderStatus('pending', '⏳ Эзэмших хүсэлт шалгагдаж байна',
        `"${escapeHtml(claim.provider_name)}" — админ шалгаж байна. Баталгаажмагц имэйлээр мэдэгдэж, мэдээллээ энд шинэчлэх боломжтой болно.`);
      return;
    }
    if (claim && claim.status === 'rejected') {
      renderStatus('rejected', 'Өмнөх эзэмших хүсэлт татгалзагдсан',
        `"${escapeHtml(claim.provider_name)}": ${escapeHtml(claim.review_note || '')}`);
    }
    await startSetup();
    return;
  }

  if (p.status === 'pending') {
    renderStatus('pending', '⏳ Баталгаажуулалт хүлээгдэж байна',
      'Админ улсын бүртгэлийн дугаар, тусгай зөвшөөрлийг шалгаж байна. Баталгаажмагц нийтэд харагдаж, имэйлээр мэдэгдэнэ. Энэ хугацаанд мэдээлэл, үнээ засаж болно.');
  } else if (p.status === 'rejected') {
    renderStatus('rejected', '✖ Бүртгэл татгалзагдсан',
      `Шалтгаан: <b>${escapeHtml(p.review_note || '')}</b><br>Мэдээллээ засаад "Засаад дахин илгээх" дарна уу.`);
  } else {
    renderStatus('approved', `✔ Нийтлэгдсэн${p.verified_at ? ' · Баталгаажсан' : ''}`,
      'Таны байгууллага PetApp дээр нийтэд харагдаж байна.');
    $('public-link').href = '/service.html?id=' + p.id;
    show('public-link', true);
    renderStats();
    loadStaff();
  }
  openForm(p);
  renderPrices();
  show('prices', true);
}

function renderStatus(type, title, text) {
  $('status').innerHTML = type ? `<div class="status-box status-${type}"><h3>${title}</h3><p>${text}</p></div>` : '';
}

// ===================================================================
// Газаргүй үед: давхардал шалгаад тохиргоо эхлүүлэх
// ===================================================================
async function startSetup() {
  // Үйлчилгээний хуудаснаас "Эзэмших хүсэлт" дарж ирсэн бол (?claim=ID)
  const fromUrl = Number(new URLSearchParams(location.search).get('claim'));
  if (fromUrl) {
    try {
      const p = await api('/api/providers/' + fromUrl);
      if (p.claimable) { openClaim(p); return; }
    } catch (e) { /* олдохгүй бол энгийн урсгал */ }
  }

  const matches = await api('/api/org/match');
  if (matches.length) {
    $('match-list').innerHTML = matches.map((m) => `
      <div class="notice">
        <div class="text">
          <b>${escapeHtml(m.name)}</b>
          <div class="meta">${CATEGORY_ICON[m.category] || ''} ${LABELS.category[m.category] || ''} · ${escapeHtml(m.address)}${m.phone ? ' · ☎ ' + escapeHtml(m.phone) : ''}</div>
          ${m.phone_match ? '<div class="meta" style="color:var(--success)">Утасны дугаар таарч байна</div>' : ''}
        </div>
        <button type="button" class="btn btn-small" data-match="${m.id}">Тийм, манайх</button>
      </div>`).join('');
    $('match-list').onclick = (e) => {
      const id = Number(e.target.dataset.match);
      if (id) openClaim(matches.find((m) => m.id === id));
    };
    show('match', true);
    return;
  }
  openSetupForm();
}

$('match-none').addEventListener('click', () => {
  show('match', false);
  openSetupForm();
});

// Шинэ газрын тохиргооны маягт
function openSetupForm() {
  show('setup-steps', true);
  show('search-instead', true);
  openForm(null);
}

// ===================================================================
// Эзэмших хүсэлт
// ===================================================================
let claimTarget = null;

function openClaim(p) {
  claimTarget = p;
  ['match', 'provider-form', 'setup-steps', 'claim-search'].forEach((id) => show(id, false));
  show('claim', true);
  show('claim-form', true);
  $('claim-place').innerHTML = `
    <b>${escapeHtml(p.name)}</b>
    <div class="meta">${CATEGORY_ICON[p.category] || ''} ${LABELS.category[p.category] || ''} · ${escapeHtml(p.address)}</div>`;
  // Тусгай зөвшөөрөл зөвхөн мал эмнэлэгт
  show('cl-license-group', p.category === 'clinic');
  $('cl-reg').focus();
}

// "Манай газар байгаа ч олдоогүй" — гараар хайх
$('open-search').addEventListener('click', () => {
  show('provider-form', false);
  show('setup-steps', false);
  show('claim', true);
  show('claim-search', true);
  show('claim-form', false);
  searchClaimable('');
  $('claim-q').focus();
});

async function searchClaimable(q) {
  const items = await api('/api/providers?sort=name' + (q ? '&q=' + encodeURIComponent(q) : ''));
  const mine = Auth.getUser().org_category;
  const free = items.filter((p) => p.claimable).sort((a, b) => (b.category === mine) - (a.category === mine));
  $('claim-results').innerHTML = free.length
    ? free.map((p) => `
        <div class="notice">
          <div class="text"><b>${escapeHtml(p.name)}</b><div class="meta">${CATEGORY_ICON[p.category] || ''} ${escapeHtml(p.address)}</div></div>
          <button type="button" class="btn btn-outline btn-small" data-claim="${p.id}">Энэ манайх</button>
        </div>`).join('')
    : '<p class="meta">Олдсонгүй.</p>';
  $('claim-results').onclick = (e) => {
    const id = Number(e.target.dataset.claim);
    if (id) openClaim(free.find((p) => p.id === id));
  };
}
let claimTimer;
$('claim-q').addEventListener('input', (e) => {
  clearTimeout(claimTimer);
  claimTimer = setTimeout(() => searchClaimable(e.target.value.trim()).catch((err) => showMessage(msg, err.message)), 400);
});

$('claim-back').addEventListener('click', () => {
  show('claim', false);
  load().catch((err) => showMessage(msg, err.message));
});

$('claim-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    provider_id: claimTarget.id,
    registration_no: $('cl-reg').value.trim(),
    license_no: claimTarget.category === 'clinic' ? $('cl-license').value.trim() : '',
    note: $('cl-note').value.trim(),
  };
  if (!body.registration_no) { showMessage(msg, 'Улсын бүртгэлийн дугаараа оруулна уу.'); return; }
  if (claimTarget.category === 'clinic' && !body.license_no) { showMessage(msg, 'Мал эмнэлгийн тусгай зөвшөөрлийн дугаарыг оруулна уу.'); return; }
  try {
    const data = await api('/api/org/claims', 'POST', body);
    show('claim', false);
    await load();
    showMessage(msg, data.message, 'success');
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// ===================================================================
// Байгууллагын маягт — p = null бол шинэ тохиргоо
// ===================================================================
function setPoint(lat, lng) {
  point = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  $('pv-coords').textContent = `✓ (${point.lat}, ${point.lng})`;
  if (marker) marker.setLatLng([lat, lng]);
  else marker = L.marker([lat, lng]).addTo(map);
  markSteps();
}

function openForm(p) {
  const user = Auth.getUser();
  const isNew = !p;
  show('provider-form', true);
  if (!map) {
    map = createMap('pv-map');
    map.on('click', (e) => setPoint(e.latlng.lat, e.latlng.lng));
  }

  // Үндсэн мэдээлэл: шинэ бол бүртгэлээс
  $('pv-name').value = p ? p.name : user.name;
  $('pv-category').value = (p && p.category) || user.org_category || 'clinic';
  $('pv-phone').value = p ? (p.phone || '') : (user.phone || '');
  $('pv-address').value = (p && p.address) || '';
  $('pv-hours').value = (p && p.work_hours) || '';
  $('pv-desc').value = (p && p.description) || '';
  $('pv-reg').value = (p && p.registration_no) || '';
  $('pv-license').value = (p && p.license_no) || '';
  // Баталгаажсаны дараа бүртгэлийн дугаар өөрчлөгдөхгүй (сервер ч хүлээж авахгүй)
  const approved = p && p.status === 'approved';
  $('pv-reg').disabled = approved;
  $('pv-reg-hint').textContent = approved ? 'Баталгаажсан тул өөрчлөх боломжгүй. Алдаатай бол админд хандана уу.' : '';

  const img = $('pv-photo-img');
  img.classList.toggle('hidden', !(p && p.photo));
  if (p && p.photo) img.src = p.photo;

  // Шинэ бол үндсэн мэдээллийг хураангуйгаар (бүртгэлд аль хэдийн оруулсан)
  show('basic-summary', isNew);
  show('basic-fields', !isNew);
  show('draft-prices-section', isNew);
  document.querySelectorAll('.section-step span').forEach((s) => s.classList.toggle('hidden', !isNew));

  if (p) {
    if (marker) { marker.remove(); marker = null; }
    setPoint(p.lat, p.lng);
    map.setView([p.lat, p.lng], 15);
  } else {
    map.setView(UB_CENTER, 12);
    draft = [];
    renderDraft();
  }
  $('pv-submit').textContent = isNew ? 'Шалгуулахаар илгээх' : p.status === 'rejected' ? 'Засаад дахин илгээх' : 'Хадгалах';
  applyKind();
  setTimeout(() => map.invalidateSize(), 50);
}

// Төрлөөс хамаарах агуулга (жишээ текст, тусгай зөвшөөрөл, санал болгох үйлчилгээ)
function applyKind() {
  const k = kind();
  const cat = $('pv-category').value;
  $('page-title').textContent = `${CATEGORY_ICON[cat] || '🏥'} ${state && state.provider ? 'Миний байгууллага' : k.title}`;
  $('pv-hours').placeholder = k.hours;
  $('pv-desc').placeholder = k.desc;
  show('license-group', k.license);
  $('sum-name').textContent = $('pv-name').value;
  $('sum-meta').textContent = `${CATEGORY_ICON[cat]} ${LABELS.category[cat]} · ☎ ${$('pv-phone').value || '—'}`;
  renderSuggestions();
  markSteps();
}
$('pv-category').addEventListener('change', applyKind);
['pv-name', 'pv-phone'].forEach((id) => $(id).addEventListener('input', applyKind));
$('edit-basic').addEventListener('click', () => { show('basic-summary', false); show('basic-fields', true); });

// Алхмын заагч: аль хэсэг бөглөгдсөнийг ✓ болгоно
function markSteps() {
  const filled = {
    info: !!($('pv-address').value.trim() && point),
    verify: !!($('pv-reg').value.trim() && (!kind().license || $('pv-license').value.trim())),
    prices: draft.some((d) => d.service_name && d.price !== ''),
  };
  document.querySelectorAll('#setup-steps li[data-step]').forEach((li) => li.classList.toggle('done', filled[li.dataset.step]));
}
['pv-address', 'pv-reg', 'pv-license'].forEach((id) => $(id).addEventListener('input', markSteps));

// ----- Тохиргооны үеийн үнүүд (draft) -----
function renderSuggestions() {
  const used = new Set([...draft.map((d) => d.service_name), ...((state && state.prices) || []).map((x) => x.service_name)]);
  const chips = kind().services.filter((s) => !used.has(s))
    .map((s) => `<button type="button" class="chip" data-svc="${escapeHtml(s)}">+ ${escapeHtml(s)}</button>`).join('');
  $('draft-suggest').innerHTML = chips;
  $('price-suggest').innerHTML = chips ? `<span class="meta">Санал болгох:</span> ${chips}` : '';
}

function renderDraft() {
  $('draft-list').innerHTML = draft.map((d, i) => `
    <div class="draft-row">
      <input value="${escapeHtml(d.service_name)}" data-i="${i}" data-f="service_name" placeholder="Үйлчилгээ" maxlength="150">
      <input value="${escapeHtml(d.price)}" data-i="${i}" data-f="price" type="number" min="0" step="500" placeholder="Үнэ ₮">
      <button type="button" class="link-btn danger" data-remove="${i}" aria-label="Хасах">✕</button>
    </div>`).join('');
  renderSuggestions();
  markSteps();
}
function addDraft(name) {
  draft.push({ service_name: name, price: '' });
  renderDraft();
  // Шинэ мөрийн үнийн талбар руу курсор
  const inputs = $('draft-list').querySelectorAll('input[data-f="price"]');
  inputs[inputs.length - 1].focus();
}
$('draft-suggest').addEventListener('click', (e) => { if (e.target.dataset.svc) addDraft(e.target.dataset.svc); });
$('draft-add').addEventListener('click', () => {
  draft.push({ service_name: '', price: '' });
  renderDraft();
  $('draft-list').querySelectorAll('input[data-f="service_name"]')[draft.length - 1].focus();
});
$('draft-list').addEventListener('input', (e) => {
  const i = e.target.dataset.i;
  if (i === undefined) return;
  draft[i][e.target.dataset.f] = e.target.value;
  markSteps();
});
$('draft-list').addEventListener('click', (e) => {
  if (e.target.dataset.remove === undefined) return;
  draft.splice(Number(e.target.dataset.remove), 1);
  renderDraft();
});

// ----- Илгээх / хадгалах -----
$('provider-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pvMsg = $('pv-msg');
  const val = (id) => $(id).value.trim();
  const isNew = !state.provider;
  // Хөтөч дээр урьдчилан шалгах (сервер дахин шалгана)
  const fail = (text, id) => { showMessage(pvMsg, text); if (id) $(id).focus(); };
  if (!val('pv-name') || !val('pv-phone')) { show('basic-summary', false); show('basic-fields', true); return fail('Нэр, утсаа оруулна уу.', 'pv-name'); }
  if (!val('pv-address')) return fail('Хаягаа оруулна уу.', 'pv-address');
  if (!point) return fail('Газрын зураг дээр байршлаа тэмдэглэнэ үү.');
  if (!$('pv-reg').disabled && !val('pv-reg')) return fail('Улсын бүртгэлийн дугаараа оруулна уу.', 'pv-reg');
  if (kind().license && !val('pv-license')) return fail('Мал эмнэлгийн тусгай зөвшөөрлийн дугаарыг оруулна уу.', 'pv-license');
  const prices = isNew ? draft.filter((d) => d.service_name.trim() || d.price !== '') : [];
  if (prices.some((d) => !d.service_name.trim() || d.price === '')) return fail('Үйлчилгээ бүрийн нэр, үнийг бөглөнө үү (хэрэггүйг ✕ дарж хасна).');
  const file = $('pv-photo').files[0];
  if (file && file.size > 5 * 1024 * 1024) return fail('Зургийн хэмжээ 5 MB-аас ихгүй байна.');

  const fd = new FormData();
  fd.append('name', val('pv-name'));
  fd.append('category', $('pv-category').value);
  fd.append('phone', val('pv-phone'));
  fd.append('address', val('pv-address'));
  fd.append('work_hours', val('pv-hours'));
  fd.append('description', val('pv-desc'));
  fd.append('registration_no', val('pv-reg'));
  fd.append('license_no', kind().license ? val('pv-license') : '');
  fd.append('lat', point.lat);
  fd.append('lng', point.lng);
  if (file) fd.append('photo', file);
  if (isNew) fd.append('prices', JSON.stringify(prices.map((d) => ({ service_name: d.service_name.trim(), price: Number(d.price) }))));

  const btn = $('pv-submit');
  btn.disabled = true;
  try {
    const data = isNew ? await apiForm('/api/org/provider', 'POST', fd) : await apiForm('/api/org/provider', 'PUT', fd);
    $('pv-photo').value = '';
    await load();
    showMessage(msg, data.message || 'Хадгалагдлаа.', 'success');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    showMessage(pvMsg, err.message);
  } finally {
    btn.disabled = false;
  }
});

// ===================================================================
// Статистик (баталгаажсан үед)
// ===================================================================
function renderStats() {
  const s = state.stats;
  const tiles = [
    [s.view_count, 'Хуудсыг үзсэн'],
    [s.avg_rating ?? '—', 'Дундаж үнэлгээ'],
    [s.review_count, 'Нийт сэтгэгдэл'],
    [s.reviews_month, 'Сүүлийн 30 хоногт'],
  ];
  $('stat-tiles').innerHTML = tiles
    .map(([n, label]) => `<div class="card stat"><div class="stat-number">${n}</div><div class="meta">${label}</div></div>`).join('');
  $('recent-reviews').innerHTML = `
    <h3 style="margin-top:0">💬 Сүүлийн сэтгэгдлүүд</h3>
    ${s.recent_reviews.length
      ? s.recent_reviews.map((r) => `
          <div class="reply">
            <div>${stars(r.rating)} <b>${escapeHtml(r.author_name)}</b> <span class="meta">· ${formatDate(r.created_at)}</span></div>
            <div>${escapeHtml(r.comment)}</div>
          </div>`).join('')
      : '<p class="meta">Одоогоор сэтгэгдэл алга.</p>'}`;
  show('stats', true);
}

// ===================================================================
// Үнийн удирдлага (бүртгэсний дараа)
// ===================================================================
const priceMsg = $('price-msg');
let editPriceId = null;

function renderPrices() {
  $('price-table').innerHTML = `
    <thead><tr><th>Үйлчилгээ</th><th>Үнэ</th><th>Шинэчилсэн</th><th></th></tr></thead>
    <tbody>
      ${state.prices.map((x) => `
        <tr>
          <td>${escapeHtml(x.service_name)}</td>
          <td><b>${formatPrice(x.price)}</b></td>
          <td>${formatDate(x.updated_at)}</td>
          <td>
            <button class="link-btn" data-edit="${x.id}">Засах</button>
            <button class="link-btn danger" data-delete="${x.id}">Устгах</button>
          </td>
        </tr>`).join('') || '<tr><td colspan="4" class="meta">Үнэ оруулаагүй байна.</td></tr>'}
    </tbody>`;
  renderSuggestions();
}

function resetPriceForm() {
  editPriceId = null;
  $('price-form').reset();
  $('pr-submit').textContent = 'Нэмэх';
  show('pr-cancel', false);
}
$('pr-cancel').addEventListener('click', resetPriceForm);

// Санал болгосон үйлчилгээг дарахад нэрийг бөглөөд үнэ рүү шилжинэ
$('price-suggest').addEventListener('click', (e) => {
  if (!e.target.dataset.svc) return;
  resetPriceForm();
  $('pr-name').value = e.target.dataset.svc;
  $('pr-price').focus();
});

$('price-table').addEventListener('click', async (e) => {
  const editId = Number(e.target.dataset.edit);
  const delId = Number(e.target.dataset.delete);
  if (editId) {
    const x = state.prices.find((p) => p.id === editId);
    editPriceId = editId;
    $('pr-name').value = x.service_name;
    $('pr-price').value = x.price;
    $('pr-submit').textContent = 'Хадгалах';
    show('pr-cancel', true);
  }
  if (delId && confirm('Энэ үнийг устгах уу?')) {
    try {
      await api('/api/org/prices/' + delId, 'DELETE');
      state = await api('/api/org/me');
      renderPrices();
    } catch (err) {
      showMessage(priceMsg, err.message);
    }
  }
});

$('price-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { service_name: $('pr-name').value.trim(), price: Number($('pr-price').value) };
  if (!body.service_name || $('pr-price').value === '') {
    showMessage(priceMsg, 'Үйлчилгээний нэр, үнийг оруулна уу.');
    return;
  }
  try {
    if (editPriceId) await api('/api/org/prices/' + editPriceId, 'PUT', body);
    else await api('/api/org/prices', 'POST', body);
    resetPriceForm();
    priceMsg.className = 'message';
    state = await api('/api/org/me');
    renderPrices();
  } catch (err) {
    showMessage(priceMsg, err.message);
  }
});

load().catch((err) => showMessage(msg, err.message));

// ===================================================================
// Ажилтны "Мэргэжилтэн болох" хүсэлтийг батлах (баталгаажсан мал эмнэлэг)
// ===================================================================
async function loadStaff() {
  const items = await api('/api/org/expert-requests');
  show('staff', items.length > 0);
  $('staff-list').innerHTML = items.map((r) => `
    <div class="notice">
      <div class="text"><b>${escapeHtml(r.user_name)}</b><div class="meta">Үнэмлэх: ${escapeHtml(r.license_no)} · ${formatDate(r.created_at)}</div></div>
      ${r.endorsed_at
        ? '<span class="tag tag-ok">✔ Баталсан</span>'
        : `<button type="button" class="btn btn-small" data-endorse="${r.id}">Манай ажилтан мөн</button>`}
    </div>`).join('');
}
$('staff-list').addEventListener('click', async (e) => {
  const id = e.target.dataset.endorse;
  if (!id) return;
  try {
    const data = await api(`/api/org/expert-requests/${id}/endorse`, 'POST');
    showMessage(msg, data.message, 'success');
    await loadStaff();
  } catch (err) {
    showMessage(msg, err.message);
  }
});
