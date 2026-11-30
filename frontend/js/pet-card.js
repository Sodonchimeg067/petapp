// Амьтны дижитал карт (UC-05.3)
// Хоёр горимтой:
//   /pet-card.html?id=3        → эзэн өөрөө (нэвтэрсэн) харах, хэвлэх, холбоос удирдах
//   /pet-card.html?token=abc.. → QR уншуулсан хэн ч харах (нэвтрэх шаардлагагүй)
const params = new URLSearchParams(location.search);
const petId = params.get('id');
let token = params.get('token');

const msg = document.getElementById('msg');

// Нийтийн холбоос (QR код энэ хаягийг агуулна)
function publicUrl() {
  return `${location.origin}/pet-card.html?token=${encodeURIComponent(token)}`;
}

// Картыг зурах. data = { pet, records, owner_name, owner_phone }
function renderCard(data) {
  const p = data.pet;
  document.title = p.name + ' — Дижитал карт';

  // Вакцин/туулга тус бүрийн зөвхөн одоогийн (сүүлийн) бүртгэл
  const current = data.records.filter((r) => r.is_current);
  const history = data.records.filter((r) => !r.is_current);

  const recordRow = (r) => `
    <tr>
      <td>${LABELS.record[r.type]}</td>
      <td>${escapeHtml(r.name)}</td>
      <td>${formatDate(r.date)}</td>
      <td>${formatDate(r.next_due_date) || '—'}</td>
      <td class="no-print-badge">${r.is_current ? dueBadge(r.days_left) : ''}</td>
    </tr>`;

  document.getElementById('card-root').innerHTML = `
    <!-- Нүүр тал: иргэний үнэмлэх маягийн карт -->
    <div class="id-card">
      <div class="id-top">🐾 PetApp · Тэжээвэр амьтны карт</div>
      <div class="id-body">
        ${p.photo
          ? `<img class="id-photo" src="${escapeHtml(p.photo)}" alt="${escapeHtml(p.name)}">`
          : '<div class="id-photo no-photo">🐾</div>'}
        <div class="id-fields">
          <div class="id-name">${escapeHtml(p.name)}</div>
          <div><span>Төрөл:</span> ${escapeHtml(p.species)}${p.breed ? ', ' + escapeHtml(p.breed) : ''}</div>
          <div><span>Хүйс:</span> ${LABELS.gender[p.gender] || '—'}</div>
          ${p.birth_date ? `<div><span>Төрсөн:</span> ${formatDate(p.birth_date)} (${petAge(p.birth_date)})</div>` : ''}
          ${p.color ? `<div><span>Өнгө:</span> ${escapeHtml(p.color)}</div>` : ''}
          <div><span>Эзэн:</span> ${escapeHtml(data.owner_name)}</div>
          ${data.owner_phone
            ? `<div><span>Утас:</span> <a href="tel:${escapeHtml(data.owner_phone)}">${escapeHtml(data.owner_phone)}</a></div>`
            : ''}
        </div>
        <div class="id-qr">
          <img src="/api/pets/card/${encodeURIComponent(token)}/qr" alt="QR код">
          <div>Уншуулж картыг үзнэ үү</div>
        </div>
      </div>
      ${p.notes ? `<div class="id-notes">⚠ ${escapeHtml(p.notes)}</div>` : ''}
    </div>

    ${!data.owner_phone && !data.is_owner ? `
      <div class="card no-print">
        Энэ амьтныг олсон бол <a href="/login.html">нэвтэрч</a> эзний утсыг харна уу,
        эсвэл <a href="/listing-form.html">"олдсон" зар нийтэлнэ</a> үү.
      </div>` : ''}

    <!-- Ар тал: вакцин, туулгын бүртгэл -->
    <div class="card record-sheet">
      <h3 style="margin-top:0">💉 Вакцин, туулгын бүртгэл</h3>
      ${current.length ? `
        <div class="table-wrap">
          <table class="records">
            <thead><tr><th>Төрөл</th><th>Нэр</th><th>Хийлгэсэн</th><th>Дараагийн</th><th class="no-print-badge">Төлөв</th></tr></thead>
            <tbody>${current.map(recordRow).join('')}</tbody>
          </table>
        </div>` : '<p class="meta">Бүртгэл алга.</p>'}
      ${history.length ? `
        <details class="history">
          <summary>Өмнөх бүртгэл (${history.length})</summary>
          <div class="table-wrap">
            <table class="records">
              <tbody>${history.map(recordRow).join('')}</tbody>
            </table>
          </div>
        </details>` : ''}
      <p class="meta" style="margin-bottom:0">Шинэчилсэн: ${todayLocal()}</p>
    </div>`;
}

// ----- Эзний горим -----
async function loadOwner() {
  requireLogin();
  const pet = await api('/api/pets/' + petId);
  token = pet.card_token;
  document.getElementById('owner-tools').classList.remove('hidden');
  document.getElementById('back-link').href = '/pet.html?id=' + pet.id;
  // Эзэнд өөрийнх нь утсыг харуулахын тулд /api/users/me-ээс авна
  const me = await api('/api/users/me');
  renderCard({ pet, records: pet.records, owner_name: me.name, owner_phone: me.phone, is_owner: true });
}

// ----- Нийтийн горим (QR-ээр орсон) -----
async function loadPublic() {
  const data = await api('/api/pets/card/' + encodeURIComponent(token));
  renderCard(data);
}

// ----- Эзний товчнууд -----
const toolMsg = document.getElementById('tool-msg');

document.getElementById('print-btn').addEventListener('click', () => window.print());

// Хэвлэхийн өмнө "Өмнөх бүртгэл" хэсгийг дэлгэнэ (хаалттай <details> хэвлэгддэггүй)
window.addEventListener('beforeprint', () => {
  document.querySelectorAll('details.history').forEach((d) => { d.open = true; });
});

// Холбоосыг санах ой руу хуулах. (clipboard API нь зөвхөн https/localhost дээр ажиллана)
document.getElementById('copy-btn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(publicUrl());
    showMessage(toolMsg, 'Холбоос хуулагдлаа.', 'success');
  } catch (e) {
    prompt('Холбоосыг хуулна уу:', publicUrl()); // хуучин хөтөчид гараар хуулуулна
  }
});

// Шинэ токен үүсгэж, хуучин QR-ийг хүчингүй болгох
document.getElementById('regen-btn').addEventListener('click', async () => {
  if (!confirm('Хуучин QR код, холбоос ажиллахаа болино. Хэвлэсэн картаа дахин хэвлэх шаардлагатай. Үргэлжлүүлэх үү?')) return;
  try {
    await api(`/api/pets/${petId}/card-token`, 'POST');
    await loadOwner(); // шинэ токеноор картыг дахин зурна
    showMessage(toolMsg, 'Шинэ холбоос үүслээ.', 'success');
  } catch (err) {
    showMessage(toolMsg, err.message);
  }
});

// ----- Эхлэл -----
if (petId) loadOwner().catch((err) => showMessage(msg, err.message));
else if (token) loadPublic().catch((err) => showMessage(msg, err.message));
else showMessage(msg, 'Карт олдсонгүй.');
