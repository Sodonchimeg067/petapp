// Үйлчилгээний газрын жагсаалт (UC-02)
//   - Ангилал, нэр/хаягаар шүүх
//   - "Миний ойролцоо": хөтчөөс байршил авч ойрыг нь эхэлж харуулах, радиусаар шүүх
//   - Газрын зураг дээр тэмдэглэгээ; жагсаалтаас дарахад зураг дээр нээгдэнэ

// Шүүлтүүрийн одоогийн төлөв. lat/lng нь хэрэглэгчийн байршил (зөвшөөрсөн бол).
const state = { category: '', q: '', sort: 'rating', radius: '', lat: null, lng: null };
const msg = document.getElementById('msg');

// Газрын зураг, тэмдэглэгээнүүд
const map = createMap('map');
const markerLayer = L.layerGroup().addTo(map);
const markersById = {}; // газрын ID → тэмдэглэгээ (жагсаалтаас дарахад нээхэд)
let meMarker = null;    // хэрэглэгчийн байршлын цэг

// URL-аас ангиллыг авах (жишээ нь /services.html?category=clinic)
const urlCategory = new URLSearchParams(location.search).get('category');
if (urlCategory && LABELS.category[urlCategory]) state.category = urlCategory;

// Нэг газрын карт
function cardHtml(p) {
  return `
    <div class="card provider-card" data-id="${p.id}">
      <div class="provider-top">
        <span class="tag tag-status">${CATEGORY_ICON[p.category] || ''} ${LABELS.category[p.category] || escapeHtml(p.category)}</span>
        ${p.distance_km !== null ? `<span class="meta">📍 ${formatDistance(p.distance_km)}</span>` : ''}
      </div>
      ${p.photo ? `<img class="provider-thumb" src="${escapeHtml(p.photo)}" alt="" loading="lazy">` : ''}
      <h3><a href="/service.html?id=${p.id}">${escapeHtml(p.name)}</a>${p.verified ? ' <span class="badge-verified" title="Баталгаажсан байгууллага">✔</span>' : ''}</h3>
      <div class="meta">
        ${p.review_count
          ? `${stars(p.avg_rating)} <b>${p.avg_rating}</b> (${p.review_count} сэтгэгдэл)`
          : 'Үнэлгээ алга'}
      </div>
      <div class="meta">🏠 ${escapeHtml(p.address)}</div>
      ${p.work_hours ? `<div class="meta">🕘 ${escapeHtml(p.work_hours)}</div>` : ''}
      <div class="actions">
        <a class="btn btn-small" href="/service.html?id=${p.id}">Дэлгэрэнгүй</a>
        ${p.phone ? `<a class="btn btn-outline btn-small" href="tel:${escapeHtml(p.phone)}">📞 ${escapeHtml(p.phone)}</a>` : ''}
        <button type="button" class="btn btn-outline btn-small" data-show="${p.id}">🗺 Зураг дээр</button>
      </div>
    </div>`;
}

// Газрын зураг дээр тэмдэглэгээ тавих
function renderMarkers(items) {
  markerLayer.clearLayers();
  Object.keys(markersById).forEach((k) => delete markersById[k]);
  items.forEach((p) => {
    const m = L.marker([p.lat, p.lng])
      .bindPopup(`<b>${escapeHtml(p.name)}</b><br>${LABELS.category[p.category] || ''}
                  ${p.review_count ? '<br>' + stars(p.avg_rating) + ' ' + p.avg_rating : ''}
                  <br><a href="/service.html?id=${p.id}">Дэлгэрэнгүй</a>`)
      .addTo(markerLayer);
    markersById[p.id] = m;
  });
  // Бүх тэмдэглэгээ (болон миний байршил) багтахаар зургийг томруулна/жижигрүүлнэ
  const points = items.map((p) => [p.lat, p.lng]);
  if (state.lat !== null) points.push([state.lat, state.lng]);
  if (points.length) map.fitBounds(points, { padding: [30, 30], maxZoom: 15 });
}

// Серверээс газрууд татах
async function load() {
  const params = new URLSearchParams();
  if (state.category) params.set('category', state.category);
  if (state.q) params.set('q', state.q);
  params.set('sort', state.sort);
  if (state.lat !== null) {
    params.set('lat', state.lat);
    params.set('lng', state.lng);
    if (state.radius) params.set('radius', state.radius);
  }

  const list = document.getElementById('list');
  try {
    const items = await api('/api/providers?' + params);
    document.getElementById('count').textContent = `${items.length} газар олдлоо`;
    list.innerHTML = items.length
      ? items.map(cardHtml).join('')
      : '<p class="empty">Газар олдсонгүй. Шүүлтүүрээ өөрчилж үзнэ үү.</p>';
    renderMarkers(items);
  } catch (err) {
    list.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
  }
}

// ----- Үйл явдлууд -----

// Ангиллын таб
const tabs = document.getElementById('category-tabs');
tabs.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.category === state.category));
tabs.addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  tabs.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  tab.classList.add('active');
  state.category = tab.dataset.category;
  load();
});

// Хайлт: бичиж дуусаад 400мс хүлээгээд хайна (товч бүрт сервер рүү хүсэлт илгээхгүй)
let searchTimer;
document.getElementById('q').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.q = e.target.value.trim(); load(); }, 400);
});

document.getElementById('sort').addEventListener('change', (e) => { state.sort = e.target.value; load(); });
document.getElementById('radius').addEventListener('change', (e) => { state.radius = e.target.value; load(); });

// Жагсаалтаас "Зураг дээр" дарахад тухайн газрыг зураг дээр нээнэ
document.getElementById('list').addEventListener('click', (e) => {
  const id = e.target.dataset.show;
  if (!id || !markersById[id]) return;
  map.setView(markersById[id].getLatLng(), 16);
  markersById[id].openPopup();
  document.getElementById('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
});

// "Миний ойролцоо" — хөтөч байршил асууна. Хэрэглэгч зөвшөөрөхгүй байж болно.
document.getElementById('locate-btn').addEventListener('click', () => {
  if (!navigator.geolocation) {
    showMessage(msg, 'Таны хөтөч байршил тодорхойлохыг дэмжихгүй байна.');
    return;
  }
  const btn = document.getElementById('locate-btn');
  btn.disabled = true;
  btn.textContent = '📍 Байршил тогтоож байна...';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.lat = pos.coords.latitude;
      state.lng = pos.coords.longitude;
      state.sort = 'distance';
      document.getElementById('sort').value = 'distance';
      document.getElementById('radius').disabled = false;
      // Миний байршлыг цэнхэр цэгээр
      if (meMarker) meMarker.setLatLng([state.lat, state.lng]);
      else meMarker = L.circleMarker([state.lat, state.lng], { radius: 8, color: '#1e6fd9', fillOpacity: 0.8 })
        .bindPopup('Таны байршил').addTo(map);
      btn.disabled = false;
      btn.textContent = '📍 Байршил шинэчлэх';
      msg.className = 'message';
      load();
    },
    (err) => {
      btn.disabled = false;
      btn.textContent = '📍 Миний ойролцоо';
      showMessage(msg, err.code === err.PERMISSION_DENIED
        ? 'Байршил ашиглахыг зөвшөөрөөгүй байна. Хөтчийн тохиргооноос зөвшөөрнө үү.'
        : 'Байршлыг тодорхойлж чадсангүй. Дахин оролдоно уу.');
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 }
  );
});

// Байршилгүй үед "Ойроос нь" эрэмбийг сонговол байршил асууна
document.getElementById('sort').addEventListener('change', (e) => {
  if (e.target.value === 'distance' && state.lat === null) document.getElementById('locate-btn').click();
});

load();
