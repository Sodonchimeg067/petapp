// Админ: үйлчилгээний газар, үнийн мэдээлэл удирдах (UC-08)
// admin.js-ийн дараа ачаална (Admin.register, msg ашиглана).

const providerEditor = document.getElementById('provider-editor');
const providerForm = document.getElementById('provider-form');
const providerMsg = document.getElementById('provider-msg');
let providers = [];        // жагсаалт (хайлтыг хөтөч дээр шүүнэ)
let editProvider = null;   // засаж буй газар (null бол шинэ)
let pvMap = null;          // маягтын газрын зураг
let pvMarker = null;
let pvPoint = null;        // сонгосон байршил { lat, lng }

// Ангиллын сонголт
document.getElementById('pv-category').innerHTML = Object.entries(LABELS.category)
  .map(([k, v]) => `<option value="${k}">${CATEGORY_ICON[k]} ${v}</option>`).join('');

// Газрын төлөвийн шошго
const PROVIDER_STATUS = {
  approved: '<span class="tag tag-ok">Нийтлэгдсэн</span>',
  pending: '<span class="tag tag-soon">Хүлээгдэж буй</span>',
  rejected: '<span class="tag tag-overdue">Татгалзсан</span>',
};

// ----- Жагсаалт -----
function renderProviders() {
  const q = document.getElementById('provider-q').value.trim().toLowerCase();
  const rows = providers.filter((p) => !q || p.name.toLowerCase().includes(q) || p.address.toLowerCase().includes(q));
  document.getElementById('provider-table').innerHTML = `
    <thead><tr><th>Нэр</th><th>Ангилал</th><th>Хаяг</th><th>Төлөв / эзэн</th><th>Үнэлгээ</th><th>Үзсэн</th><th></th></tr></thead>
    <tbody>
      ${rows.map((p) => `
        <tr>
          <td><a href="/service.html?id=${p.id}" target="_blank">${escapeHtml(p.name)}</a></td>
          <td>${CATEGORY_ICON[p.category] || ''} ${LABELS.category[p.category] || escapeHtml(p.category)}</td>
          <td>${escapeHtml(p.address)}</td>
          <td>
            ${PROVIDER_STATUS[p.status] || p.status}
            ${p.verified_at ? ' <span class="badge-verified">✔</span>' : ''}
            <div class="meta">${p.owner_name ? escapeHtml(p.owner_name) : 'Админ оруулсан'}</div>
          </td>
          <td>${p.review_count ? `${p.avg_rating} (${p.review_count})` : '—'}</td>
          <td>${p.view_count}</td>
          <td><button class="link-btn" data-edit="${p.id}">Засах</button></td>
        </tr>`).join('') || '<tr><td colspan="7" class="meta">Газар олдсонгүй.</td></tr>'}
    </tbody>`;
}

async function loadProviders() {
  providers = await api('/api/admin/providers'); // бүх төлөвтэй (хүлээгдэж буйг оруулаад)
  renderProviders();
}
Admin.register('providers', loadProviders);
document.getElementById('provider-q').addEventListener('input', renderProviders);
document.getElementById('provider-table').addEventListener('click', (e) => {
  if (e.target.dataset.edit) openProvider(Number(e.target.dataset.edit)).catch((err) => showMessage(msg, err.message));
});

// ----- Маягт -----

// Газрын зураг дээр цэг тавих
function setPvPoint(lat, lng) {
  pvPoint = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  document.getElementById('pv-coords').textContent = `(${pvPoint.lat}, ${pvPoint.lng})`;
  if (pvMarker) pvMarker.setLatLng([lat, lng]);
  else pvMarker = L.marker([lat, lng]).addTo(pvMap);
}

// Газрын зургийг маягт анх нээгдэх үед л үүсгэнэ (нуугдсан div дээр Leaflet буруу хэмжээ авдаг)
function ensurePvMap() {
  if (pvMap) return;
  pvMap = createMap('pv-map');
  pvMap.on('click', (e) => setPvPoint(e.latlng.lat, e.latlng.lng));
}

// id өгвөл засах, үгүй бол шинэ газар
async function openProvider(id) {
  providerForm.reset();
  providerMsg.className = 'message';
  pvPoint = null;
  document.getElementById('pv-coords').textContent = '';
  providerEditor.classList.remove('hidden');
  ensurePvMap();
  if (pvMarker) { pvMarker.remove(); pvMarker = null; }

  if (id) {
    editProvider = await api('/api/admin/providers/' + id);
    document.getElementById('provider-title').textContent = 'Газар засах: ' + editProvider.name;
    document.getElementById('pv-name').value = editProvider.name;
    document.getElementById('pv-category').value = editProvider.category;
    document.getElementById('pv-address').value = editProvider.address;
    document.getElementById('pv-phone').value = editProvider.phone || '';
    document.getElementById('pv-hours').value = editProvider.work_hours || '';
    setPvPoint(editProvider.lat, editProvider.lng);
    pvMap.setView([editProvider.lat, editProvider.lng], 15);
    renderPrices();
  } else {
    editProvider = null;
    document.getElementById('provider-title').textContent = 'Газар нэмэх';
    pvMap.setView(UB_CENTER, 12);
  }
  document.getElementById('provider-delete').classList.toggle('hidden', !id);
  document.getElementById('price-block').classList.toggle('hidden', !id);
  // Нуугдаж байгаад гарч ирсэн тул Leaflet-д хэмжээгээ дахин тооцуулна
  setTimeout(() => pvMap.invalidateSize(), 50);
  providerEditor.scrollIntoView({ behavior: 'smooth' });
}

document.getElementById('provider-new').addEventListener('click', () => openProvider(null));
document.getElementById('provider-cancel').addEventListener('click', () => providerEditor.classList.add('hidden'));

providerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    name: document.getElementById('pv-name').value.trim(),
    category: document.getElementById('pv-category').value,
    address: document.getElementById('pv-address').value.trim(),
    phone: document.getElementById('pv-phone').value.trim(),
    work_hours: document.getElementById('pv-hours').value.trim(),
    lat: pvPoint ? pvPoint.lat : '',
    lng: pvPoint ? pvPoint.lng : '',
  };
  // Хөтөч дээр урьдчилан шалгах
  if (!body.name || !body.address) { showMessage(providerMsg, 'Нэр, хаягийг оруулна уу.'); return; }
  if (!pvPoint) { showMessage(providerMsg, 'Газрын зураг дээр байршлыг тэмдэглэнэ үү.'); return; }
  try {
    const data = editProvider
      ? await api('/api/admin/providers/' + editProvider.id, 'PUT', body)
      : await api('/api/admin/providers', 'POST', body);
    await loadProviders();
    // Шинэ газар бол засах горимд шилжинэ — үнэ нэмэх боломжтой болно
    await openProvider(data.id);
    showMessage(providerMsg, 'Хадгалагдлаа.', 'success');
  } catch (err) {
    showMessage(providerMsg, err.message);
  }
});

document.getElementById('provider-delete').addEventListener('click', async () => {
  if (!editProvider) return;
  if (!confirm(`"${editProvider.name}"-г устгах уу? Үнэ, сэтгэгдэл нь хамт устна.`)) return;
  try {
    await api('/api/admin/providers/' + editProvider.id, 'DELETE');
    providerEditor.classList.add('hidden');
    showMessage(msg, 'Газар устгагдлаа.', 'success');
    await loadProviders();
  } catch (err) {
    showMessage(providerMsg, err.message);
  }
});

// ----- Үнийн жагсаалт -----
const priceForm = document.getElementById('price-form');
const priceMsg = document.getElementById('price-msg');
let editPriceId = null;

// Үйлчилгээний нэрийг санал болгох (нэр нэгдмэл байвал үнэ харьцуулах ажиллана)
api('/api/providers/services').then((names) => {
  document.getElementById('pr-names').innerHTML = names.map((n) => `<option value="${escapeHtml(n)}">`).join('');
}).catch(() => {});

function renderPrices() {
  document.getElementById('price-table').innerHTML = `
    <thead><tr><th>Үйлчилгээ</th><th>Үнэ</th><th>Эх сурвалж</th><th>Шинэчилсэн</th><th></th></tr></thead>
    <tbody>
      ${editProvider.prices.map((x) => `
        <tr>
          <td>${escapeHtml(x.service_name)}</td>
          <td>${formatPrice(x.price)}</td>
          <td>${escapeHtml(x.source || '—')}</td>
          <td>${formatDate(x.updated_at)}</td>
          <td>
            <button class="link-btn" data-price-edit="${x.id}">Засах</button>
            <button class="link-btn danger" data-price-delete="${x.id}">Устгах</button>
          </td>
        </tr>`).join('') || '<tr><td colspan="5" class="meta">Үнэ оруулаагүй.</td></tr>'}
    </tbody>`;
}

function resetPriceForm() {
  editPriceId = null;
  priceForm.reset();
  document.getElementById('pr-submit').textContent = 'Нэмэх';
  document.getElementById('pr-cancel').classList.add('hidden');
}
document.getElementById('pr-cancel').addEventListener('click', resetPriceForm);

// Засварласны дараа үнийн жагсаалтыг дахин татна
async function reloadPrices() {
  editProvider = await api('/api/admin/providers/' + editProvider.id);
  renderPrices();
}

document.getElementById('price-table').addEventListener('click', async (e) => {
  const editId = Number(e.target.dataset.priceEdit);
  const delId = Number(e.target.dataset.priceDelete);
  if (editId) {
    const x = editProvider.prices.find((p) => p.id === editId);
    editPriceId = editId;
    document.getElementById('pr-name').value = x.service_name;
    document.getElementById('pr-price').value = x.price;
    document.getElementById('pr-source').value = x.source || '';
    document.getElementById('pr-submit').textContent = 'Хадгалах';
    document.getElementById('pr-cancel').classList.remove('hidden');
  }
  if (delId) {
    if (!confirm('Энэ үнийг устгах уу?')) return;
    try {
      await api('/api/admin/prices/' + delId, 'DELETE');
      await reloadPrices();
    } catch (err) {
      showMessage(priceMsg, err.message);
    }
  }
});

priceForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    service_name: document.getElementById('pr-name').value.trim(),
    price: Number(document.getElementById('pr-price').value),
    source: document.getElementById('pr-source').value.trim(),
  };
  if (!body.service_name || document.getElementById('pr-price').value === '') {
    showMessage(priceMsg, 'Үйлчилгээний нэр, үнийг оруулна уу.');
    return;
  }
  try {
    if (editPriceId) await api('/api/admin/prices/' + editPriceId, 'PUT', body);
    else await api(`/api/admin/providers/${editProvider.id}/prices`, 'POST', body);
    resetPriceForm();
    priceMsg.className = 'message';
    await reloadPrices();
  } catch (err) {
    showMessage(priceMsg, err.message);
  }
});
