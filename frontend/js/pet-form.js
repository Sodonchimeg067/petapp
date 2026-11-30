// Амьтан нэмэх / засах маягт (UC-05.1)
// /pet-form.html       → шинэ амьтан
// /pet-form.html?id=3  → 3 дугаар амьтныг засах
requireLogin();

const editId = new URLSearchParams(location.search).get('id');
const form = document.getElementById('pet-form');
const msg = document.getElementById('msg');

// Төрлийн сонголтыг нийтлэг жагсаалтаас (api.js → SPECIES) бөглөнө
const speciesSelect = document.getElementById('species');
SPECIES.forEach((s) => speciesSelect.insertAdjacentHTML('beforeend', `<option>${s}</option>`));

// Төрсөн огноо: ирээдүйн огноо сонгуулахгүй
document.getElementById('birth_date').max = todayLocal();

// Зураг сонгоход урьдчилан харуулах
const preview = document.getElementById('preview');
document.getElementById('photo').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  preview.src = URL.createObjectURL(file); // хөтөч дээрх түр холбоос
  preview.classList.remove('hidden');
});

// ----- Засах горим: одоогийн утгуудыг бөглөх -----
async function loadForEdit() {
  document.getElementById('form-title').textContent = 'Амьтны мэдээлэл засах';
  document.title = 'Амьтан засах — PetApp';
  document.getElementById('cancel-link').href = '/pet.html?id=' + editId;

  const p = await api('/api/pets/' + editId);
  document.getElementById('name').value = p.name;
  // Жагсаалтад байхгүй төрөл байвал нэмж өгнө
  if (!SPECIES.includes(p.species)) speciesSelect.insertAdjacentHTML('beforeend', `<option>${escapeHtml(p.species)}</option>`);
  speciesSelect.value = p.species;
  document.getElementById('breed').value = p.breed || '';
  document.getElementById('color').value = p.color || '';
  document.getElementById('gender').value = p.gender || 'unknown';
  document.getElementById('birth_date').value = formatDate(p.birth_date);
  document.getElementById('notes').value = p.notes || '';
  if (p.photo) {
    preview.src = p.photo;
    preview.classList.remove('hidden');
  }
}

// ----- Илгээх -----
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  // Хөтөч дээр урьдчилан шалгах (NFR-28). Сервер дээр дахин шалгана.
  if (!document.getElementById('name').value.trim()) {
    showMessage(msg, 'Амьтны нэрийг оруулна уу.');
    return;
  }
  const birth = document.getElementById('birth_date').value;
  if (birth && birth > todayLocal()) {
    showMessage(msg, 'Төрсөн огноо ирээдүйд байж болохгүй.');
    return;
  }
  const file = document.getElementById('photo').files[0];
  if (file && file.size > 5 * 1024 * 1024) {
    showMessage(msg, 'Зургийн хэмжээ 5 MB-аас ихгүй байна.');
    return;
  }

  const formData = new FormData(form); // бүх талбар + зургийг нэг дор цуглуулна
  const btn = document.getElementById('submit-btn');
  btn.disabled = true; // давхар дарахаас сэргийлнэ
  try {
    const data = editId
      ? await apiForm('/api/pets/' + editId, 'PUT', formData)
      : await apiForm('/api/pets', 'POST', formData);
    location.href = '/pet.html?id=' + data.id;
  } catch (err) {
    showMessage(msg, err.message);
    btn.disabled = false;
  }
});

if (editId) loadForEdit().catch((err) => showMessage(msg, err.message));
