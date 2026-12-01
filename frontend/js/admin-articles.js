// Админ: зөвлөгөө/нийтлэл болон вакцин, туулгын дүрэм удирдах (UC-08, UC-08.8)
// admin.js-ийн дараа ачаална.

// =====================================================================
// Нийтлэл
// =====================================================================
const articleEditor = document.getElementById('article-editor');
const articleForm = document.getElementById('article-form');
const articleMsg = document.getElementById('article-msg');
let editArticleId = null;

// Сэдвийн сонголт (api.js → TOPICS)
document.getElementById('ar-topic').innerHTML = Object.entries(TOPICS)
  .map(([k, t]) => `<option value="${k}">${t.icon} ${t.label}</option>`).join('');

// UTC огноог <input type="datetime-local">-ийн хэлбэрт ("2026-12-01T10:00", орон нутгийн цагаар)
function toLocalInput(iso) {
  const d = iso ? new Date(iso) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function loadArticles() {
  const items = await api('/api/admin/articles');
  document.getElementById('article-table').innerHTML = `
    <thead><tr><th>Гарчиг</th><th>Зохиогч</th><th>Сэдэв</th><th>Төлөв / огноо</th><th></th></tr></thead>
    <tbody>
      ${items.map((a) => `
        <tr>
          <td>${a.scheduled || a.status !== 'published' ? escapeHtml(a.title) : `<a href="/article.html?id=${a.id}" target="_blank">${escapeHtml(a.title)}</a>`}</td>
          <td>${a.author_name ? escapeHtml(a.author_name) + (a.author_role === 'expert' ? ' <span class="badge-expert">эмч</span>' : '') : '<span class="meta">Редакц</span>'}</td>
          <td>${TOPICS[a.topic] ? TOPICS[a.topic].icon + ' ' + TOPICS[a.topic].label : escapeHtml(a.topic)}</td>
          <td>
            ${a.status === 'pending' ? '<span class="tag tag-soon">Шалгах</span>' : a.status === 'rejected' ? '<span class="tag tag-overdue">Буцаасан</span>' : ''}
            ${formatDateTime(a.published_at)} ${a.scheduled && a.status === 'published' ? '<span class="tag tag-soon">Төлөвлөсөн</span>' : ''}
          </td>
          <td>
            <button class="link-btn" data-edit="${a.id}">${a.status === 'pending' ? 'Унших / засах' : 'Засах'}</button>
            ${a.status === 'pending' ? `
              <button class="link-btn" data-review="${a.id}" data-act="approve">✔ Нийтлэх</button>
              <button class="link-btn danger" data-review="${a.id}" data-act="reject">Буцаах</button>` : ''}
          </td>
        </tr>`).join('') || '<tr><td colspan="5" class="meta">Нийтлэл алга.</td></tr>'}
    </tbody>`;
}
Admin.register('articles', loadArticles);

// Агуулгыг бичих явцад баруун талд нийтлэгдэх байдлаар нь харуулна (api.js → renderArticle)
const contentInput = document.getElementById('ar-content');
function updatePreview() {
  document.getElementById('ar-preview').innerHTML = contentInput.value.trim()
    ? renderArticle(contentInput.value)
    : '<p class="meta">Агуулга бичихэд энд харагдана.</p>';
}
contentInput.addEventListener('input', updatePreview);

async function openArticle(id) {
  articleForm.reset();
  articleMsg.className = 'message';
  editArticleId = id;
  document.getElementById('ar-photo-current').classList.add('hidden');

  if (id) {
    const a = await api('/api/admin/articles/' + id);
    document.getElementById('article-title').textContent = 'Нийтлэл засах';
    document.getElementById('ar-title').value = a.title;
    document.getElementById('ar-topic').value = a.topic;
    contentInput.value = a.content;
    document.getElementById('ar-published').value = toLocalInput(a.published_at);
    if (a.photo) {
      document.getElementById('ar-photo-img').src = a.photo;
      document.getElementById('ar-photo-current').classList.remove('hidden');
    }
  } else {
    document.getElementById('article-title').textContent = 'Нийтлэл бичих';
    document.getElementById('ar-published').value = toLocalInput();
  }
  document.getElementById('article-delete').classList.toggle('hidden', !id);
  updatePreview();
  articleEditor.classList.remove('hidden');
  articleEditor.scrollIntoView({ behavior: 'smooth' });
}

document.getElementById('article-new').addEventListener('click', () => openArticle(null));
document.getElementById('article-cancel').addEventListener('click', () => articleEditor.classList.add('hidden'));
document.getElementById('article-table').addEventListener('click', async (e) => {
  if (e.target.dataset.edit) openArticle(Number(e.target.dataset.edit)).catch((err) => showMessage(msg, err.message));
  // Мэргэжилтний шалгалт хүлээж буй нийтлэл
  if (e.target.dataset.review) {
    let reason = '';
    if (e.target.dataset.act === 'reject') {
      reason = prompt('Юуг засах шаардлагатай вэ? (зохиогчид имэйлээр очно)');
      if (!reason || reason.trim().length < 3) return;
    } else if (!confirm('Энэ нийтлэлийг нийтлэх үү?')) {
      return;
    }
    try {
      const data = await api(`/api/admin/articles/${e.target.dataset.review}/review`, 'PATCH', { action: e.target.dataset.act, reason: reason.trim() });
      showMessage(msg, data.message, 'success');
      await loadArticles();
    } catch (err) {
      showMessage(msg, err.message);
    }
  }
});

articleForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = document.getElementById('ar-title').value.trim();
  const content = contentInput.value.trim();
  if (!title) { showMessage(articleMsg, 'Гарчгийг оруулна уу.'); return; }
  if (content.length < 20) { showMessage(articleMsg, 'Агуулга хамгийн багадаа 20 тэмдэгт.'); return; }
  const file = document.getElementById('ar-photo').files[0];
  if (file && file.size > 5 * 1024 * 1024) { showMessage(articleMsg, 'Зургийн хэмжээ 5 MB-аас ихгүй байна.'); return; }

  // Зурагтай тул FormData (multipart) ашиглана
  const fd = new FormData();
  fd.append('title', title);
  fd.append('topic', document.getElementById('ar-topic').value);
  fd.append('content', content);
  const published = document.getElementById('ar-published').value;
  // datetime-local нь орон нутгийн цаг → серверт UTC ISO болгож илгээнэ
  if (published) fd.append('published_at', new Date(published).toISOString());
  if (file) fd.append('photo', file);
  if (document.getElementById('ar-remove-photo').checked) fd.append('remove_photo', '1');

  try {
    const data = editArticleId
      ? await apiForm('/api/admin/articles/' + editArticleId, 'PUT', fd)
      : await apiForm('/api/admin/articles', 'POST', fd);
    await loadArticles();
    await openArticle(data.id);
    showMessage(articleMsg, 'Хадгалагдлаа.', 'success');
  } catch (err) {
    showMessage(articleMsg, err.message);
  }
});

document.getElementById('article-delete').addEventListener('click', async () => {
  if (!editArticleId || !confirm('Энэ нийтлэлийг устгах уу?')) return;
  try {
    await api('/api/admin/articles/' + editArticleId, 'DELETE');
    articleEditor.classList.add('hidden');
    showMessage(msg, 'Нийтлэл устгагдлаа.', 'success');
    await loadArticles();
  } catch (err) {
    showMessage(articleMsg, err.message);
  }
});

// =====================================================================
// Вакцин, туулгын дүрэм (UC-08.8)
// =====================================================================
const ruleForm = document.getElementById('rule-form');
const ruleMsg = document.getElementById('rule-msg');
let rules = [];
let editRuleId = null;

async function loadRules() {
  rules = await api('/api/admin/vaccine-rules');
  document.getElementById('rule-table').innerHTML = `
    <thead><tr><th>Төрөл</th><th>Нэр</th><th>Давтамж</th><th>Ашигласан бүртгэл</th><th></th></tr></thead>
    <tbody>
      ${rules.map((r) => `
        <tr>
          <td>${LABELS.record[r.type]}</td>
          <td>${escapeHtml(r.name)}</td>
          <td>${r.interval_days} хоног</td>
          <td>${r.usage_count}</td>
          <td>
            <button class="link-btn" data-edit="${r.id}">Засах</button>
            <button class="link-btn danger" data-delete="${r.id}">Устгах</button>
          </td>
        </tr>`).join('') || '<tr><td colspan="5" class="meta">Дүрэм алга.</td></tr>'}
    </tbody>`;
}
Admin.register('rules', loadRules);

function resetRuleForm() {
  editRuleId = null;
  ruleForm.reset();
  document.getElementById('ru-submit').textContent = 'Нэмэх';
  document.getElementById('ru-cancel').classList.add('hidden');
}
document.getElementById('ru-cancel').addEventListener('click', resetRuleForm);

document.getElementById('rule-table').addEventListener('click', async (e) => {
  const editId = Number(e.target.dataset.edit);
  const delId = Number(e.target.dataset.delete);
  if (editId) {
    const r = rules.find((x) => x.id === editId);
    editRuleId = editId;
    document.getElementById('ru-type').value = r.type;
    document.getElementById('ru-name').value = r.name;
    document.getElementById('ru-days').value = r.interval_days;
    document.getElementById('ru-submit').textContent = 'Хадгалах';
    document.getElementById('ru-cancel').classList.remove('hidden');
    document.getElementById('ru-name').focus();
  }
  if (delId) {
    const r = rules.find((x) => x.id === delId);
    const note = r.usage_count ? ` ${r.usage_count} бүртгэл хэвээр үлдэнэ, гэхдээ дүрэмтэй холбоогүй болно.` : '';
    if (!confirm(`"${r.name}" дүрмийг устгах уу?${note}`)) return;
    try {
      await api('/api/admin/vaccine-rules/' + delId, 'DELETE');
      await loadRules();
    } catch (err) {
      showMessage(ruleMsg, err.message);
    }
  }
});

ruleForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    type: document.getElementById('ru-type').value,
    name: document.getElementById('ru-name').value.trim(),
    interval_days: Number(document.getElementById('ru-days').value),
  };
  if (!body.name || !body.interval_days) { showMessage(ruleMsg, 'Нэр, давтамжийг оруулна уу.'); return; }
  try {
    if (editRuleId) await api('/api/admin/vaccine-rules/' + editRuleId, 'PUT', body);
    else await api('/api/admin/vaccine-rules', 'POST', body);
    resetRuleForm();
    showMessage(ruleMsg, 'Хадгалагдлаа.', 'success');
    await loadRules();
  } catch (err) {
    showMessage(ruleMsg, err.message);
  }
});
