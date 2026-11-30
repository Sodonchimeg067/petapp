// Зарын жагсаалт: шүүх, хайх, газрын зураг дээр харах (UC-01, UC-01.1, UC-01.3)

// Шүүлтүүрийн одоогийн төлөв
const state = { type: '', species: '', status: 'active', q: '', page: 1, view: 'list' };
let map = null;
let markers = null;

// Төрлийн сонголтыг бөглөх
const speciesSelect = document.getElementById('species');
SPECIES.forEach((s) => speciesSelect.insertAdjacentHTML('beforeend', `<option>${s}</option>`));

// Нэг зарын карт (HTML)
function cardHtml(l) {
  const photo = l.photo
    ? `<img src="${escapeHtml(l.photo)}" alt="">`
    : '<div class="no-photo">🐾</div>';
  return `
    <a class="card listing-card" href="/listing/${l.id}">
      ${photo}
      <div class="body">
        <span class="tag tag-${l.type}">${LABELS.type[l.type]}</span>
        ${l.status !== 'active' ? `<span class="tag tag-status">${LABELS.status[l.status]}</span>` : ''}
        <h3>${escapeHtml(l.species)}${l.color ? ', ' + escapeHtml(l.color) : ''}</h3>
        <div class="meta">📍 ${escapeHtml(l.location)}</div>
        <div class="meta">📅 ${formatDate(l.event_date)}</div>
      </div>
    </a>`;
}

// Серверээс зар татаж харуулах
async function load() {
  const params = new URLSearchParams();
  if (state.type) params.set('type', state.type);
  if (state.species) params.set('species', state.species);
  if (state.q) params.set('q', state.q);
  params.set('status', state.status);
  params.set('page', state.page);

  const list = document.getElementById('list');
  try {
    const data = await api('/api/listings?' + params);
    list.innerHTML = data.items.length
      ? data.items.map(cardHtml).join('')
      : '<p class="empty">Зар олдсонгүй.</p>';
    renderPager(data.page, data.pages);
    renderMarkers(data.items);
  } catch (err) {
    list.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
  }
}

function renderPager(page, pages) {
  const pager = document.getElementById('pager');
  if (pages <= 1) { pager.innerHTML = ''; return; }
  pager.innerHTML = `
    <button class="btn btn-outline btn-small" ${page <= 1 ? 'disabled' : ''} data-go="${page - 1}">← Өмнөх</button>
    <span>${page} / ${pages}</span>
    <button class="btn btn-outline btn-small" ${page >= pages ? 'disabled' : ''} data-go="${page + 1}">Дараах →</button>`;
}
document.getElementById('pager').addEventListener('click', (e) => {
  const go = e.target.dataset.go;
  if (go) { state.page = Number(go); load(); }
});

// Газрын зураг дээр тэмдэглэгээ тавих
function renderMarkers(items) {
  if (!map) return;
  markers.clearLayers();
  items.filter((l) => l.lat && l.lng).forEach((l) => {
    // NFR-22: яг цэг биш, ойролцоо бүсийг тойргоор харуулна
    L.circle([l.lat, l.lng], {
      radius: 500,
      color: l.type === 'lost' ? '#c0392b' : '#2e7d32',
    })
      .bindPopup(`<b>${LABELS.type[l.type]}: ${escapeHtml(l.species)}</b><br>${escapeHtml(l.location)}<br><a href="/listing/${l.id}">Дэлгэрэнгүй</a>`)
      .addTo(markers);
  });
}

// ----- Үйл явдлууд -----
document.getElementById('type-tabs').addEventListener('click', (e) => {
  if (!e.target.dataset || e.target.dataset.type === undefined) return;
  document.querySelectorAll('#type-tabs .tab').forEach((t) => t.classList.remove('active'));
  e.target.classList.add('active');
  state.type = e.target.dataset.type;
  state.page = 1;
  load();
});
speciesSelect.addEventListener('change', (e) => { state.species = e.target.value; state.page = 1; load(); });
document.getElementById('status').addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; load(); });

// Хайлт: бичиж дуусаад 400мс хүлээгээд хайна
let searchTimer;
document.getElementById('q').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 400);
});

// Жагсаалт / газрын зураг солих
function setView(view) {
  state.view = view;
  document.getElementById('view-list').classList.toggle('active', view === 'list');
  document.getElementById('view-map').classList.toggle('active', view === 'map');
  document.getElementById('list').classList.toggle('hidden', view !== 'list');
  document.getElementById('map').classList.toggle('hidden', view !== 'map');
  if (view === 'map' && !map) {
    map = createMap('map');
    markers = L.layerGroup().addTo(map);
    load();
  }
  if (map) setTimeout(() => map.invalidateSize(), 50);
}
document.getElementById('view-list').addEventListener('click', () => setView('list'));
document.getElementById('view-map').addEventListener('click', () => setView('map'));

// URL-аас төрлийг авах (жишээ: /listings.html?type=lost)
const urlType = new URLSearchParams(location.search).get('type');
if (urlType) {
  const tab = document.querySelector(`#type-tabs [data-type="${urlType}"]`);
  if (tab) tab.click(); else load();
} else {
  load();
}
