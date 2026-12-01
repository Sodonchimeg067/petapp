// Систем доторх мэдэгдэл (🔔) — вакцины сануулга болон зарын хариу нэг дор.
// Мэдэгдэл дээр дарахад уншсан болгоод холбогдох хуудас руу шилжинэ.
requireLogin();

const msg = document.getElementById('msg');
let items = [];
let kind = '';   // '' — бүгд, 'reminder', 'reply'

// Нэг мэдэгдлийн гарчиг, тайлбар
function describe(n) {
  if (n.kind === 'reminder') {
    return {
      icon: '💉',
      title: `${escapeHtml(n.pet_name)} — ${LABELS.record[n.item_type] || ''}: ${escapeHtml(n.item)}`,
      detail: `Хугацаа: ${formatDate(n.due_date)} ${dueBadge(n.days_left)}`,
    };
  }
  return {
    icon: '💬',
    title: `${escapeHtml(n.author)} таны "${LABELS.type[n.item_type] || ''}: ${escapeHtml(n.item)}" зарт хариу бичлээ`,
    detail: `<span class="quote" style="display:block;margin:4px 0 0">${escapeHtml(n.message)}</span>`,
  };
}

function render() {
  const shown = items.filter((n) => !kind || n.kind === kind);
  document.getElementById('read-all-btn').classList.toggle('hidden', !items.some((n) => !n.read_at));
  document.getElementById('list').innerHTML = shown.length
    ? shown.map((n) => {
        const d = describe(n);
        return `
          <a class="notice notice-link ${n.read_at ? '' : 'unread'}" href="${n.link}" data-kind="${n.kind}" data-id="${n.id}">
            <span class="notice-icon" aria-hidden="true">${d.icon}</span>
            <div class="text">
              ${d.title}
              <div class="meta">${d.detail}</div>
              <div class="meta">${formatDate(n.created_at)}</div>
            </div>
          </a>`;
      }).join('')
    : '<p class="empty">Мэдэгдэл алга.</p>';
}

async function load() {
  items = await api('/api/notifications');
  render();
}

// Шүүлтүүрийн таб
document.getElementById('kind-tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  document.querySelectorAll('#kind-tabs .tab').forEach((t) => t.classList.toggle('active', t === tab));
  kind = tab.dataset.kind;
  render();
});

// Мэдэгдэл дээр дарахад: уншсан болгоод холбоос руу шилжинэ
document.getElementById('list').addEventListener('click', async (e) => {
  const a = e.target.closest('a.notice-link');
  if (!a || !a.classList.contains('unread')) return; // уншсан бол шууд шилжинэ
  e.preventDefault();
  try {
    await api(`/api/notifications/${a.dataset.kind}/${a.dataset.id}/read`, 'PATCH');
  } catch (err) { /* уншсан болгож чадаагүй ч хуудас руу шилжинэ */ }
  location.href = a.getAttribute('href');
});

document.getElementById('read-all-btn').addEventListener('click', async () => {
  try {
    await api('/api/notifications/read-all', 'POST');
    await load();
    refreshBell();
  } catch (err) {
    showMessage(msg, err.message);
  }
});

load().catch((err) => showMessage(msg, err.message));
