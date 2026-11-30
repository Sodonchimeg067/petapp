// Амьтны профайл хуудас (UC-05.1, UC-05.2)
//   - Амьтны мэдээлэл, засах/устгах, дижитал карт, зар нийтлэх холбоос
//   - Вакцин/туулгын бүртгэлийн хүснэгт, нэмэх/засах/устгах
requireLogin();

const petId = new URLSearchParams(location.search).get('id');
if (!petId) location.href = '/pets.html';

const msg = document.getElementById('msg');
const recordForm = document.getElementById('record-form');
const recordMsg = document.getElementById('record-msg');
const ruleSelect = document.getElementById('rule_id');

let pet = null;        // серверээс авсан амьтан + бүртгэлүүд
let rules = [];        // вакцин/туулгын дүрмүүд (interval_days-тай)
let editRecordId = null; // засаж буй бүртгэлийн ID (null бол шинэ)

// ----- Амьтны мэдээлэл -----
function renderPet() {
  document.title = pet.name + ' — PetApp';
  document.getElementById('pet-info').innerHTML = `
    ${pet.photo
      ? `<img class="pet-photo" src="${escapeHtml(pet.photo)}" alt="${escapeHtml(pet.name)}">`
      : '<div class="no-photo">🐾</div>'}
    <div>
      <h2 style="margin-top:0">${escapeHtml(pet.name)}</h2>
      <dl class="info">
        <dt>Төрөл, үүлдэр</dt><dd>${escapeHtml(pet.species)}${pet.breed ? ', ' + escapeHtml(pet.breed) : ''}</dd>
        <dt>Хүйс</dt><dd>${LABELS.gender[pet.gender] || '—'}</dd>
        <dt>Төрсөн огноо</dt><dd>${pet.birth_date ? `${formatDate(pet.birth_date)} (${petAge(pet.birth_date)})` : '—'}</dd>
        ${pet.color ? `<dt>Өнгө</dt><dd>${escapeHtml(pet.color)}</dd>` : ''}
        ${pet.notes ? `<dt>Тэмдэглэл</dt><dd>${escapeHtml(pet.notes)}</dd>` : ''}
      </dl>
      <div class="actions">
        <a class="btn btn-small" href="/pet-card.html?id=${pet.id}">🪪 Дижитал карт</a>
        <a class="btn btn-outline btn-small" href="/pet-form.html?id=${pet.id}">Засах</a>
        <!-- UC-06.3: Амьтан төөрвөл профайлаас нь шууд зар нийтлэх -->
        <a class="btn btn-outline btn-small" href="/listing-form.html?pet_id=${pet.id}">Алга болсон зар нийтлэх</a>
        <button class="btn btn-danger btn-small" type="button" id="delete-pet">Устгах</button>
      </div>
    </div>`;

  document.getElementById('delete-pet').addEventListener('click', deletePet);
}

// ----- Бүртгэлийн хүснэгт -----
function renderRecords() {
  const tbody = document.getElementById('record-rows');
  if (!pet.records.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="meta">Бүртгэл алга. Доорх маягтаар нэмнэ үү.</td></tr>';
    return;
  }
  tbody.innerHTML = pet.records.map((r) => `
    <tr class="${r.is_current ? '' : 'old'}">
      <td>${LABELS.record[r.type]}</td>
      <td>${escapeHtml(r.name)}</td>
      <td>${formatDate(r.date)}</td>
      <td>${formatDate(r.next_due_date) || '—'}</td>
      <td>${r.is_current ? dueBadge(r.days_left) : '<span class="meta">Түүх</span>'}</td>
      <td>
        <button type="button" class="link-btn" data-edit="${r.id}">Засах</button>
        <button type="button" class="link-btn danger" data-delete="${r.id}">Устгах</button>
      </td>
    </tr>`).join('');
}

// Хүснэгтийн товчнууд (event delegation)
document.getElementById('record-rows').addEventListener('click', async (e) => {
  const editId = e.target.dataset.edit;
  const deleteId = e.target.dataset.delete;
  if (editId) startEdit(Number(editId));
  if (deleteId) {
    if (!confirm('Энэ бүртгэлийг устгах уу?')) return;
    try {
      await api(`/api/pets/${petId}/records/${deleteId}`, 'DELETE');
      await load();
    } catch (err) {
      showMessage(msg, err.message);
    }
  }
});

// ----- Бүртгэлийн маягт -----

// Дүрмийн сонголтыг бөглөх: вакцин, туулга гэж бүлэглэнэ + "Бусад"
function fillRules() {
  const group = (type, label) => `
    <optgroup label="${label}">
      ${rules.filter((r) => r.type === type)
        .map((r) => `<option value="${r.id}">${escapeHtml(r.name)}</option>`).join('')}
    </optgroup>`;
  ruleSelect.innerHTML = group('vaccine', 'Вакцин') + group('deworming', 'Туулга') +
    '<option value="">Бусад (жагсаалтад байхгүй)</option>';
}

// Сонгосон дүрэм ба огнооноос дараагийн хугацааг тооцоолж бөглөнө.
// (Сервер мөн адил тооцдог; энд зөвхөн хэрэглэгчид урьдчилан харуулна.)
function updateNextDue() {
  const rule = rules.find((r) => String(r.id) === ruleSelect.value);
  const custom = !rule;
  document.getElementById('custom-fields').classList.toggle('hidden', !custom);
  document.getElementById('rule-hint').textContent = rule ? `Давтамж: ${rule.interval_days} хоног тутам` : '';

  const date = document.getElementById('date').value;
  if (rule && date) {
    const d = new Date(date + 'T00:00:00Z'); // UTC-ээр тооцвол өдөр зөрөхгүй
    d.setUTCDate(d.getUTCDate() + rule.interval_days);
    document.getElementById('next_due_date').value = d.toISOString().slice(0, 10);
  }
}
ruleSelect.addEventListener('change', updateNextDue);
document.getElementById('date').addEventListener('change', updateNextDue);

// Маягтыг "шинэ бүртгэл" төлөвт оруулах
function resetRecordForm() {
  editRecordId = null;
  recordForm.reset();
  document.getElementById('record-title').textContent = 'Шинэ бүртгэл нэмэх';
  document.getElementById('record-submit').textContent = 'Нэмэх';
  document.getElementById('record-cancel').classList.add('hidden');
  document.getElementById('date').value = todayLocal();
  updateNextDue();
}
document.getElementById('record-cancel').addEventListener('click', resetRecordForm);

// Хүснэгтээс "Засах" дарахад маягтыг тухайн бүртгэлээр бөглөнө
function startEdit(id) {
  const r = pet.records.find((x) => x.id === id);
  if (!r) return;
  editRecordId = id;
  // Дүрэм устсан (rule_id = NULL) бол "Бусад" гэж харуулна
  ruleSelect.value = r.rule_id && rules.some((x) => x.id === r.rule_id) ? r.rule_id : '';
  document.getElementById('type').value = r.type;
  document.getElementById('rec-name').value = r.name;
  document.getElementById('date').value = formatDate(r.date);
  updateNextDue();
  // Хадгалсан хугацааг дарж бичихгүйн тулд updateNextDue-ийн дараа тавина
  document.getElementById('next_due_date').value = formatDate(r.next_due_date);

  document.getElementById('record-title').textContent = 'Бүртгэл засах';
  document.getElementById('record-submit').textContent = 'Хадгалах';
  document.getElementById('record-cancel').classList.remove('hidden');
  document.getElementById('record-card').scrollIntoView({ behavior: 'smooth' });
}

recordForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    rule_id: ruleSelect.value || null,
    type: document.getElementById('type').value,
    name: document.getElementById('rec-name').value,
    date: document.getElementById('date').value,
    next_due_date: document.getElementById('next_due_date').value || null,
  };
  // Хөтөч дээр урьдчилан шалгах. Сервер дээр дахин шалгана.
  if (!body.date || body.date > todayLocal()) {
    showMessage(recordMsg, 'Хийлгэсэн огноог зөв оруулна уу (ирээдүйн огноо байж болохгүй).');
    return;
  }
  if (!body.rule_id && !body.name.trim()) {
    showMessage(recordMsg, 'Вакцин/туулгын нэрийг оруулна уу.');
    return;
  }
  if (body.next_due_date && body.next_due_date <= body.date) {
    showMessage(recordMsg, 'Дараагийн хугацаа нь хийлгэсэн огнооноос хойш байх ёстой.');
    return;
  }
  try {
    if (editRecordId) await api(`/api/pets/${petId}/records/${editRecordId}`, 'PUT', body);
    else await api(`/api/pets/${petId}/records`, 'POST', body);
    resetRecordForm();
    showMessage(recordMsg, 'Хадгалагдлаа.', 'success');
    await load();
    refreshBell(); // шинэ бүртгэл хуучин сануулгыг хааж болох тул хонхыг шинэчилнэ
  } catch (err) {
    showMessage(recordMsg, err.message);
  }
});

// ----- Амьтан устгах -----
async function deletePet() {
  if (!confirm(`"${pet.name}"-ийн профайл, вакцины бүх бүртгэл устна. Үргэлжлүүлэх үү?`)) return;
  try {
    await api('/api/pets/' + petId, 'DELETE');
    location.href = '/pets.html';
  } catch (err) {
    showMessage(msg, err.message);
  }
}

// ----- Ачаалах -----
async function load() {
  pet = await api('/api/pets/' + petId);
  renderPet();
  renderRecords();
}

(async function init() {
  try {
    rules = await api('/api/vaccine-rules');
    fillRules();
    resetRecordForm();
    document.getElementById('date').max = todayLocal();
    await load();
  } catch (err) {
    showMessage(msg, err.message);
  }
})();
