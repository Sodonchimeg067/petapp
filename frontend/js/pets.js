// Миний амьтад хуудас (UC-05.1, UC-05.4)
//   1) Систем доторх сануулгууд (уншсан болгох)
//   2) Ойрын 30 хоногт хийлгэх вакцин/туулга
//   3) Амьтдын жагсаалт — амьтан бүрийн хамгийн ойрын хугацаатай
requireLogin();

const msg = document.getElementById('msg');

// ----- 1) Сануулгууд -----
async function loadNotifications() {
  const list = document.getElementById('notice-list');
  const items = await api('/api/reminders');
  const unread = items.filter((n) => !n.read_at).length;
  document.getElementById('read-all-btn').classList.toggle('hidden', unread === 0);

  if (!items.length) {
    list.innerHTML = '<p class="meta">Одоогоор сануулга алга. Хугацаа ойртоход энд болон имэйлээр мэдэгдэнэ.</p>';
    return;
  }
  list.innerHTML = items.map((n) => `
    <div class="notice ${n.read_at ? '' : 'unread'}">
      <div class="text">
        <a href="/pet.html?id=${n.pet_id}">${escapeHtml(n.pet_name)}</a> —
        ${LABELS.record[n.type]}: ${escapeHtml(n.name)}
        <div class="meta">Хугацаа: ${formatDate(n.due_date)} ${dueBadge(n.days_left)}</div>
      </div>
      ${n.read_at ? '' : `<button type="button" class="link-btn" data-read="${n.id}">Уншсан</button>`}
    </div>`).join('');
}

// "Уншсан" товч — нэг мэдэгдэл (event delegation: жагсаалт дахин зурагдсан ч ажиллана)
document.getElementById('notice-list').addEventListener('click', async (e) => {
  const id = e.target.dataset.read;
  if (!id) return;
  try {
    await api(`/api/reminders/${id}/read`, 'PATCH');
    await loadNotifications();
    refreshBell(); // цэсний хонхны тоог шинэчлэх (layout.js)
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// "Бүгдийг уншсан болгох"
document.getElementById('read-all-btn').addEventListener('click', async () => {
  try {
    await api('/api/reminders/read-all', 'POST');
    await loadNotifications();
    refreshBell();
  } catch (err) {
    showMessage(msg, err.message);
  }
});

// ----- 2) Ойрын хугацаатай вакцин/туулга -----
async function loadUpcoming() {
  const list = document.getElementById('upcoming-list');
  const items = await api('/api/reminders/upcoming?days=30');
  list.innerHTML = items.length
    ? items.map((r) => `
        <div class="notice">
          <div class="text">
            <a href="/pet.html?id=${r.pet_id}">${escapeHtml(r.pet_name)}</a> —
            ${LABELS.record[r.type]}: ${escapeHtml(r.name)}
            <div class="meta">Өмнө: ${formatDate(r.date)} · Дараагийн: ${formatDate(r.next_due_date)}</div>
          </div>
          ${dueBadge(r.days_left)}
        </div>`).join('')
    : '<p class="meta">Ойрын 30 хоногт хийлгэх зүйл алга. 👍</p>';
}

// ----- 3) Амьтдын жагсаалт -----
async function loadPets() {
  const list = document.getElementById('pet-list');
  const pets = await api('/api/pets');
  if (!pets.length) {
    list.innerHTML = '<p class="empty">Та одоогоор амьтан бүртгээгүй байна. "+ Амьтан нэмэх" товчийг дарна уу.</p>';
    return;
  }
  list.innerHTML = pets.map((p) => `
    <div class="card pet-card">
      ${p.photo
        ? `<img class="pet-photo" src="${escapeHtml(p.photo)}" alt="${escapeHtml(p.name)}" loading="lazy">`
        : '<div class="no-photo">🐾</div>'}
      <div class="body">
        <h3><a href="/pet.html?id=${p.id}">${escapeHtml(p.name)}</a></h3>
        <div class="meta">
          ${escapeHtml(p.species)}${p.breed ? ', ' + escapeHtml(p.breed) : ''}
          ${p.birth_date ? ' · ' + petAge(p.birth_date) : ''}
        </div>
        <div class="meta" style="margin-top:6px">
          ${p.next_due_date
            ? `Дараагийн: ${escapeHtml(p.next_due_name)} — ${formatDate(p.next_due_date)}<br>${dueBadge(p.days_left)}`
            : 'Вакцин/туулгын бүртгэл алга'}
        </div>
      </div>
      <div class="actions">
        <a class="btn btn-small" href="/pet.html?id=${p.id}">Профайл</a>
        <a class="btn btn-outline btn-small" href="/pet-card.html?id=${p.id}">Дижитал карт</a>
      </div>
    </div>`).join('');
}

// Гурвыг зэрэг ачаална. Нэг нь алдаа гарвал мэдэгдэл харуулна.
Promise.all([loadNotifications(), loadUpcoming(), loadPets()])
  .catch((err) => showMessage(msg, err.message));
