// Мэргэжилтний "Миний нийтлэл" (UC-03 өргөтгөл)
// Эрхийг сервер шалгадаг (requireRole('expert','admin')) — энд зөвхөн тав тухын шалгалт.
requireLogin();
const me = Auth.getUser();
if (me && me.role !== 'expert' && me.role !== 'admin') location.href = '/profile.html';

const msg = document.getElementById('msg');
const $ = (id) => document.getElementById(id);
let editId = null;

$('topic').innerHTML = Object.entries(TOPICS).map(([k, t]) => `<option value="${k}">${t.icon} ${t.label}</option>`).join('');

const STATUS = {
  published: '<span class="tag tag-ok">Нийтлэгдсэн</span>',
  pending: '<span class="tag tag-soon">Шалгагдаж байна</span>',
  rejected: '<span class="tag tag-overdue">Засвар хэрэгтэй</span>',
};

async function load() {
  const data = await api('/api/articles/mine');
  $('trust-note').textContent = data.trusted
    ? 'Таны нийтлэл шууд нийтлэгдэнэ.'
    : `Эхний ${data.trusted_after} нийтлэлийг админ шалгаад нийтэлдэг. Дараагийнх нь шууд нийтлэгдэнэ.`;
  $('list').innerHTML = `
    <thead><tr><th>Гарчиг</th><th>Сэдэв</th><th>Төлөв</th><th>Сэтгэгдэл</th><th></th></tr></thead>
    <tbody>
      ${data.items.map((a) => `
        <tr>
          <td>${a.status === 'published' ? `<a href="/article.html?id=${a.id}">${escapeHtml(a.title)}</a>` : escapeHtml(a.title)}
            ${a.status === 'rejected' && a.review_note ? `<div class="meta">Админы тайлбар: ${escapeHtml(a.review_note)}</div>` : ''}</td>
          <td>${TOPICS[a.topic] ? TOPICS[a.topic].icon + ' ' + TOPICS[a.topic].label : escapeHtml(a.topic)}</td>
          <td>${STATUS[a.status] || a.status}</td>
          <td>${a.comment_count}</td>
          <td><button class="link-btn" data-edit="${a.id}">Засах</button></td>
        </tr>`).join('') || '<tr><td colspan="5" class="meta">Одоогоор нийтлэл бичээгүй байна.</td></tr>'}
    </tbody>`;
}

// Урьдчилан харах (api.js → renderArticle — аюулгүйгээр HTML болгоно)
function updatePreview() {
  const v = $('content').value;
  $('preview').innerHTML = v.trim() ? renderArticle(v) : '<p class="meta">Агуулга бичихэд энд харагдана.</p>';
  $('char-count').textContent = `(${v.trim().length} тэмдэгт)`;
}
$('content').addEventListener('input', updatePreview);

async function openEditor(id) {
  $('form').reset();
  $('form-msg').className = 'message';
  editId = id;
  $('photo-current').classList.add('hidden');
  if (id) {
    const a = await api('/api/articles/mine/' + id);
    $('title').value = a.title;
    $('topic').value = a.topic;
    $('content').value = a.content;
    if (a.photo) {
      $('photo-img').src = a.photo;
      $('photo-current').classList.remove('hidden');
    }
  }
  $('editor-title').textContent = id ? 'Нийтлэл засах' : 'Шинэ нийтлэл';
  $('delete-btn').classList.toggle('hidden', !id);
  updatePreview();
  $('editor').classList.remove('hidden');
  $('editor').scrollIntoView({ behavior: 'smooth' });
}

$('new-btn').addEventListener('click', () => openEditor(null));
$('cancel-btn').addEventListener('click', () => $('editor').classList.add('hidden'));
$('list').addEventListener('click', (e) => {
  if (e.target.dataset.edit) openEditor(Number(e.target.dataset.edit)).catch((err) => showMessage(msg, err.message));
});

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const formMsg = $('form-msg');
  const title = $('title').value.trim();
  const content = $('content').value.trim();
  if (!title) return showMessage(formMsg, 'Гарчгийг оруулна уу.');
  if (content.length < 100) return showMessage(formMsg, 'Агуулга хамгийн багадаа 100 тэмдэгт.');
  const file = $('photo').files[0];
  if (file && file.size > 5 * 1024 * 1024) return showMessage(formMsg, 'Зургийн хэмжээ 5 MB-аас ихгүй байна.');

  const fd = new FormData();
  fd.append('title', title);
  fd.append('topic', $('topic').value);
  fd.append('content', content);
  if (file) fd.append('photo', file);
  if ($('remove-photo').checked) fd.append('remove_photo', '1');
  $('submit-btn').disabled = true;
  try {
    const data = editId ? await apiForm('/api/articles/' + editId, 'PUT', fd) : await apiForm('/api/articles', 'POST', fd);
    $('editor').classList.add('hidden');
    showMessage(msg, data.message, 'success');
    await load();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    showMessage(formMsg, err.message);
  } finally {
    $('submit-btn').disabled = false;
  }
});

$('delete-btn').addEventListener('click', async () => {
  if (!editId || !confirm('Энэ нийтлэлийг устгах уу?')) return;
  try {
    await api('/api/articles/' + editId, 'DELETE');
    $('editor').classList.add('hidden');
    showMessage(msg, 'Нийтлэл устгагдлаа.', 'success');
    await load();
  } catch (err) {
    showMessage($('form-msg'), err.message);
  }
});

load().catch((err) => showMessage(msg, err.message));
