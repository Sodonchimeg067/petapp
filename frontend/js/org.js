// Байгууллагын самбар (UC-02 өргөтгөл)
//   - Газаргүй: шинэ байгууллага бүртгэх эсвэл "Энэ миний байгууллага" хүсэлт
//   - Хүлээгдэж буй / татгалзсан: төлөв, шалтгаан, засаад дахин илгээх
//   - Баталгаажсан: статистик, сэтгэгдэл, мэдээлэл засах, үнэ удирдах
requireLogin();
if (Auth.getUser() && Auth.getUser().role !== 'org') location.href = '/';

const msg = document.getElementById('msg');
const show = (id, on) => document.getElementById(id).classList.toggle('hidden', !on);
let state = null;       // /api/org/me хариу
let map = null;
let marker = null;
let point = null;       // сонгосон байршил { lat, lng }

// Ангиллын сонголт (api.js → LABELS.category)
document.getElementById('pv-category').innerHTML = Object.entries(LABELS.category)
  .map(([k, v]) => `<option value="${k}">${CATEGORY_ICON[k]} ${v}</option>`).join('');

// ===================================================================
// Ачаалах ба төлөвөөр нь харуулах
// ===================================================================
async function load() {
  state = await api('/api/org/me');
  const p = state.provider;
  const claim = state.claim;

  ['start', 'claim', 'stats', 'editor', 'prices'].forEach((id) => show(id, false));
  show('public-link', false);

  if (!p) {
    // Эзэмших хүсэлт шийдвэрлэгдэхийг хүлээж байна
    if (claim && claim.status === 'pending') {
      renderStatus('pending', '⏳ Хүсэлт шалгагдаж байна',
        `"${escapeHtml(claim.provider_name)}"-г эзэмших хүсэлтийг админ шалгаж байна. Баталгаажмагц имэйлээр мэдэгдэнэ.`);
      return;
    }
    renderStatus(null);
    if (claim && claim.status === 'rejected') {
      renderStatus('rejected', 'Өмнөх хүсэлт татгалзагдсан',
        `"${escapeHtml(claim.provider_name)}": ${escapeHtml(claim.review_note || '')}. Дахин оролдох эсвэл шинээр бүртгэнэ үү.`);
    }
    show('start', true);
    return;
  }

  // Газартай
  if (p.status === 'pending') {
    renderStatus('pending', '⏳ Баталгаажуулалт хүлээгдэж байна',
      'Админ улсын бүртгэлийн дугаар, тусгай зөвшөөрлийг шалгаж байна. Баталгаажмагц нийтэд харагдаж, имэйлээр мэдэгдэнэ. Энэ хугацаанд мэдээлэл, үнээ засаж болно.');
  } else if (p.status === 'rejected') {
    renderStatus('rejected', '✖ Бүртгэл татгалзагдсан',
      `Шалтгаан: <b>${escapeHtml(p.review_note || '')}</b><br>Мэдээллээ засаад "Дахин илгээх" дарна уу.`);
  } else {
    renderStatus('approved', `✔ Нийтлэгдсэн${p.verified_at ? ' · Баталгаажсан' : ''}`,
      'Таны байгууллага PetApp дээр нийтэд харагдаж байна.');
    const link = document.getElementById('public-link');
    link.href = '/service.html?id=' + p.id;
    show('public-link', true);
    renderStats();
  }
  openEditor(p);
  renderPrices();
  show('prices', true);
}

function renderStatus(kind, title, text) {
  document.getElementById('status').innerHTML = kind
    ? `<div class="status-box status-${kind}"><h3>${title}</h3><p>${text}</p></div>`
    : '';
}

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
  document.getElementById('stat-tiles').innerHTML = tiles
    .map(([n, label]) => `<div class="card stat"><div class="stat-number">${n}</div><div class="meta">${label}</div></div>`).join('');
  document.getElementById('recent-reviews').innerHTML = `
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
// Байгууллагын маягт (шинэ бүртгэл, засвар)
// ===================================================================
function setPoint(lat, lng) {
  point = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  document.getElementById('pv-coords').textContent = `(${point.lat}, ${point.lng})`;
  if (marker) marker.setLatLng([lat, lng]);
  else marker = L.marker([lat, lng]).addTo(map);
}

// p = null бол шинэ бүртгэл
function openEditor(p) {
  show('editor', true);
  // Газрын зургийг харагдсаны дараа үүсгэнэ (нуугдсан div дээр хэмжээ буруу авдаг)
  if (!map) {
    map = createMap('pv-map');
    map.on('click', (e) => setPoint(e.latlng.lat, e.latlng.lng));
  }
  const v = (id, val) => { document.getElementById(id).value = val || ''; };
  v('pv-name', p ? p.name : Auth.getUser().name); // шинэ бол бүртгэлийн байгууллагын нэр
  // Шинэ бол бүртгэлийн үед сонгосон төрөл (users.org_category). Хүсвэл сольж болно.
  document.getElementById('pv-category').value = (p && p.category) || Auth.getUser().org_category || 'clinic';
  updateLicenseLabel();
  v('pv-address', p && p.address);
  v('pv-phone', p ? p.phone : (Auth.getUser().phone || ''));
  v('pv-hours', p && p.work_hours);
  v('pv-desc', p && p.description);
  v('pv-reg', p && p.registration_no);
  v('pv-license', p && p.license_no);

  // Баталгаажсаны дараа бүртгэлийн дугаарыг солих боломжгүй (сервер ч хүлээж авахгүй)
  const approved = p && p.status === 'approved';
  document.getElementById('pv-reg').disabled = approved;
  document.getElementById('pv-reg-hint').textContent = approved
    ? 'Баталгаажсан тул өөрчлөх боломжгүй. Алдаатай бол админд хандана уу.'
    : 'Админ шалгахад ашиглана. Нийтэд харагдахгүй.';

  const img = document.getElementById('pv-photo-img');
  img.classList.toggle('hidden', !(p && p.photo));
  if (p && p.photo) img.src = p.photo;

  if (p) {
    setPoint(p.lat, p.lng);
    map.setView([p.lat, p.lng], 15);
  } else {
    map.setView(UB_CENTER, 12);
  }
  document.getElementById('editor-title').textContent = p ? 'Байгууллагын мэдээлэл' : 'Шинэ байгууллага бүртгэх';
  document.getElementById('pv-submit').textContent =
    !p ? 'Шалгуулахаар илгээх' : p.status === 'rejected' ? 'Засаад дахин илгээх' : 'Хадгалах';
  setTimeout(() => map.invalidateSize(), 50);
}

document.getElementById('provider-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pvMsg = document.getElementById('pv-msg');
  const get = (id) => document.getElementById(id).value.trim();
  // Хөтөч дээр урьдчилан шалгах (сервер дахин шалгана)
  if (!get('pv-name') || !get('pv-address') || !get('pv-phone')) {
    showMessage(pvMsg, 'Нэр, хаяг, утсаа оруулна уу.');
    return;
  }
  if (!document.getElementById('pv-reg').disabled && !get('pv-reg')) {
    showMessage(pvMsg, 'Улсын бүртгэлийн дугаараа оруулна уу.');
    return;
  }
  if (document.getElementById('pv-category').value === 'clinic' && !get('pv-license')) {
    showMessage(pvMsg, 'Мал эмнэлгийн тусгай зөвшөөрлийн дугаарыг оруулна уу.');
    return;
  }
  if (!point) {
    showMessage(pvMsg, 'Газрын зураг дээр байршлаа тэмдэглэнэ үү.');
    return;
  }
  const file = document.getElementById('pv-photo').files[0];
  if (file && file.size > 5 * 1024 * 1024) {
    showMessage(pvMsg, 'Зургийн хэмжээ 5 MB-аас ихгүй байна.');
    return;
  }

  const fd = new FormData();
  fd.append('name', get('pv-name'));
  fd.append('category', document.getElementById('pv-category').value);
  fd.append('address', get('pv-address'));
  fd.append('phone', get('pv-phone'));
  fd.append('work_hours', get('pv-hours'));
  fd.append('description', get('pv-desc'));
  fd.append('registration_no', get('pv-reg'));
  fd.append('license_no', get('pv-license'));
  fd.append('lat', point.lat);
  fd.append('lng', point.lng);
  if (file) fd.append('photo', file);

  const btn = document.getElementById('pv-submit');
  btn.disabled = true;
  try {
    const data = state.provider
      ? await apiForm('/api/org/provider', 'PUT', fd)
      : await apiForm('/api/org/provider', 'POST', fd);
    document.getElementById('pv-photo').value = '';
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
// Эхлэх сонголт
// ===================================================================
document.getElementById('choose-new').addEventListener('click', () => {
  show('start', false);
  openEditor(null);
});
document.getElementById('choose-claim').addEventListener('click', () => {
  show('start', false);
  show('claim', true);
  searchClaimable('');
  document.getElementById('claim-q').focus();
});

// ===================================================================
// "Энэ миний байгууллага"
// ===================================================================
let claimTarget = null;

async function searchClaimable(q) {
  const items = await api('/api/providers?sort=name' + (q ? '&q=' + encodeURIComponent(q) : ''));
  // Бүртгэлийн үед сонгосон төрлийн газрууд эхэнд
  const mine = Auth.getUser().org_category;
  const free = items.filter((p) => p.claimable)
    .sort((a, b) => (b.category === mine) - (a.category === mine));
  document.getElementById('claim-results').innerHTML = free.length
    ? free.map((p) => `
        <div class="notice">
          <div class="text"><b>${escapeHtml(p.name)}</b><div class="meta">${CATEGORY_ICON[p.category] || ''} ${escapeHtml(p.address)}</div></div>
          <button type="button" class="btn btn-outline btn-small" data-claim="${p.id}" data-name="${escapeHtml(p.name)}" data-category="${p.category}">Энэ минийх</button>
        </div>`).join('')
    : '<p class="meta">Олдсонгүй. Эзэнтэй болсон газар энд харагдахгүй. Шинээр бүртгэх бол "Буцах" дарна уу.</p>';
}

let claimTimer;
document.getElementById('claim-q').addEventListener('input', (e) => {
  clearTimeout(claimTimer);
  claimTimer = setTimeout(() => searchClaimable(e.target.value.trim()).catch((err) => showMessage(msg, err.message)), 400);
});

document.getElementById('claim-results').addEventListener('click', (e) => {
  const id = e.target.dataset.claim;
  if (!id) return;
  claimTarget = Number(id);
  document.getElementById('claim-name').textContent = e.target.dataset.name;
  setClaimLicenseRequired(e.target.dataset.category === 'clinic');
  show('claim-form', true);
  document.getElementById('cl-reg').focus();
});

// Үйлчилгээний хуудаснаас "Энэ миний байгууллага" дарж ирсэн бол (?claim=ID) шууд маягтыг нээнэ
async function openClaimFromUrl() {
  const id = Number(new URLSearchParams(location.search).get('claim'));
  if (!id || state.provider || (state.claim && state.claim.status === 'pending')) return;
  try {
    const p = await api('/api/providers/' + id);
    if (!p.claimable) return;
    show('start', false);
    show('claim', true);
    await searchClaimable(p.name);
    claimTarget = p.id;
    document.getElementById('claim-name').textContent = p.name;
    setClaimLicenseRequired(p.category === 'clinic');
    show('claim-form', true);
  } catch (e) { /* газар олдохгүй бол энгийн эхлэлийг харуулна */ }
}

document.getElementById('claim-back').addEventListener('click', () => {
  show('claim-form', false);
  show('claim', false);
  show('start', true);
});

document.getElementById('claim-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api('/api/org/claims', 'POST', {
      provider_id: claimTarget,
      registration_no: document.getElementById('cl-reg').value.trim(),
      license_no: document.getElementById('cl-license').value.trim(),
      note: document.getElementById('cl-note').value.trim(),
    });
    await load();
    showMessage(msg, data.message, 'success');
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// ===================================================================
// Үнийн жагсаалт
// ===================================================================
const priceMsg = document.getElementById('price-msg');
let editPriceId = null;

api('/api/providers/services').then((names) => {
  document.getElementById('pr-names').innerHTML = names.map((n) => `<option value="${escapeHtml(n)}">`).join('');
}).catch(() => {});

function renderPrices() {
  document.getElementById('price-table').innerHTML = `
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
}

function resetPriceForm() {
  editPriceId = null;
  document.getElementById('price-form').reset();
  document.getElementById('pr-submit').textContent = 'Нэмэх';
  show('pr-cancel', false);
}
document.getElementById('pr-cancel').addEventListener('click', resetPriceForm);

document.getElementById('price-table').addEventListener('click', async (e) => {
  const editId = Number(e.target.dataset.edit);
  const delId = Number(e.target.dataset.delete);
  if (editId) {
    const x = state.prices.find((p) => p.id === editId);
    editPriceId = editId;
    document.getElementById('pr-name').value = x.service_name;
    document.getElementById('pr-price').value = x.price;
    document.getElementById('pr-submit').textContent = 'Хадгалах';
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

document.getElementById('price-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    service_name: document.getElementById('pr-name').value.trim(),
    price: Number(document.getElementById('pr-price').value),
  };
  if (!body.service_name || document.getElementById('pr-price').value === '') {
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

load().then(openClaimFromUrl).catch((err) => showMessage(msg, err.message));

// ----- Тусгай зөвшөөрөл: мал эмнэлэгт заавал (*) -----
function updateLicenseLabel() {
  const clinic = document.getElementById('pv-category').value === 'clinic';
  document.getElementById('pv-license-label').textContent = 'Тусгай зөвшөөрлийн дугаар' + (clinic ? ' *' : '');
  document.getElementById('pv-license').placeholder = clinic ? 'Мал эмнэлэгт заавал' : 'Байвал оруулна уу';
}
document.getElementById('pv-category').addEventListener('change', updateLicenseLabel);

function setClaimLicenseRequired(required) {
  document.getElementById('cl-license-label').textContent = 'Тусгай зөвшөөрлийн дугаар' + (required ? ' *' : '');
}
