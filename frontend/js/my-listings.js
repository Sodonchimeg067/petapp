// Миний зарууд (FR-37)
requireLogin();

async function load() {
  const list = document.getElementById('list');
  try {
    const items = await api('/api/listings/mine');
    list.innerHTML = items.length
      ? items.map((l) => `
          <div class="card">
            <span class="tag tag-${l.type}">${LABELS.type[l.type]}</span>
            <span class="tag tag-status">${LABELS.status[l.status]}</span>
            <h3 style="margin:8px 0 4px"><a href="/listing/${l.id}">${escapeHtml(l.species)}${l.color ? ', ' + escapeHtml(l.color) : ''}</a></h3>
            <div class="meta">📍 ${escapeHtml(l.location)} · 📅 ${formatDate(l.event_date)}</div>
            <div class="actions">
              <a class="btn btn-small" href="/listing/${l.id}">Харах / хариу</a>
              <a class="btn btn-outline btn-small" href="/listing-form.html?id=${l.id}">Засах</a>
              <a class="btn btn-outline btn-small" href="/poster.html?id=${l.id}">QR постер</a>
            </div>
          </div>`).join('')
      : '<p class="empty">Та одоогоор зар нийтлээгүй байна.</p>';
  } catch (err) {
    showMessage(document.getElementById('msg'), err.message);
  }
}
load();
