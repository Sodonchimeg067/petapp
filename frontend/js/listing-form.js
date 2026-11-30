// Зар нийтлэх / засах маягт (UC-06.1 – UC-06.4)
// /listing-form.html       → шинэ зар
// /listing-form.html?id=5  → 5 дугаар зарыг засах
requireLogin();

const editId = new URLSearchParams(location.search).get('id');
const form = document.getElementById('listing-form');
const msg = document.getElementById('msg');

// Төрлийн сонголт
const speciesSelect = document.getElementById('species');
SPECIES.forEach((s) => speciesSelect.insertAdjacentHTML('beforeend', `<option>${s}</option>`));

// Огноо: өнөөдрөөс хойш сонгуулахгүй
const today = new Date().toISOString().slice(0, 10);
document.getElementById('event_date').max = today;
document.getElementById('event_date').value = today;

// ----- Газрын зураг дээр дарж байршил сонгох -----
const map = createMap('map');
let marker = null;
function setPoint(lat, lng) {
  document.getElementById('lat').value = lat.toFixed(6);
  document.getElementById('lng').value = lng.toFixed(6);
  if (marker) marker.setLatLng([lat, lng]);
  else marker = L.marker([lat, lng]).addTo(map);
}
map.on('click', (e) => setPoint(e.latlng.lat, e.latlng.lng));

// ----- UC-06.3: Миний амьтны профайлаас бөглөх -----
// /listing-form.html?pet_id=3 гэж орвол (амьтны профайлаас) тэр амьтныг шууд сонгоно.
let myPets = [];
async function loadPets() {
  try {
    myPets = await api('/api/pets');
  } catch (e) {
    return; // амьтны жагсаалт авч чадаагүй бол энэ хэсгийг алгасна
  }
  if (!myPets.length || editId) return;
  const select = document.getElementById('pet_id');
  myPets.forEach((p) => select.insertAdjacentHTML('beforeend', `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.species)})</option>`));
  document.getElementById('pet-group').style.display = '';

  // Сонгосон амьтны мэдээллээр төрөл, өнгө, онцлогийг бөглөнө
  function fillFromPet() {
    const pet = myPets.find((p) => String(p.id) === select.value);
    if (!pet) return;
    if (!SPECIES.includes(pet.species)) speciesSelect.insertAdjacentHTML('beforeend', `<option>${escapeHtml(pet.species)}</option>`);
    speciesSelect.value = pet.species;
    if (pet.color) document.getElementById('color').value = pet.color;
    document.getElementById('features').value = [`Нэр нь ${pet.name}`, pet.breed, pet.notes]
      .filter(Boolean).join(', ').slice(0, 255);
  }
  select.addEventListener('change', fillFromPet);

  const preset = new URLSearchParams(location.search).get('pet_id');
  if (preset && myPets.some((p) => String(p.id) === preset)) {
    select.value = preset;
    fillFromPet();
  }
}

// ----- Засах горим: одоогийн утгуудыг бөглөх -----
async function loadForEdit() {
  document.getElementById('form-title').textContent = 'Зар засах';
  document.getElementById('submit-btn').textContent = 'Хадгалах';
  const l = await api('/api/listings/' + editId);
  if (!l.is_owner) { location.href = '/listing/' + editId; return; }
  form.querySelector(`input[name="type"][value="${l.type}"]`).checked = true;
  if (!SPECIES.includes(l.species)) speciesSelect.insertAdjacentHTML('beforeend', `<option>${escapeHtml(l.species)}</option>`);
  speciesSelect.value = l.species;
  document.getElementById('color').value = l.color || '';
  document.getElementById('features').value = l.features || '';
  document.getElementById('event_date').value = formatDate(l.event_date);
  document.getElementById('location').value = l.location;
  document.getElementById('description').value = l.description || '';
  if (l.lat) { setPoint(l.lat, l.lng); map.setView([l.lat, l.lng], 14); }
}

// ----- Илгээх -----
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  // Хөтөч дээр урьдчилан шалгах (NFR-28). Сервер дээр дахин шалгана.
  if (!document.getElementById('location').value.trim()) {
    showMessage(msg, 'Байршлаа оруулна уу.');
    return;
  }
  const file = document.getElementById('photo').files[0];
  if (file && file.size > 5 * 1024 * 1024) {
    showMessage(msg, 'Зургийн хэмжээ 5 MB-аас ихгүй байна.');
    return;
  }
  const formData = new FormData(form); // бүх талбар + зургийг нэг дор цуглуулна
  try {
    const data = editId
      ? await apiForm('/api/listings/' + editId, 'PUT', formData)
      : await apiForm('/api/listings', 'POST', formData);
    location.href = '/listing/' + data.id;
  } catch (err) {
    showMessage(msg, err.message);
  }
});

if (editId) loadForEdit().catch((err) => showMessage(msg, err.message));
loadPets();
