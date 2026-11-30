// Зарын дэлгэрэнгүй хуудас (UC-01.2 – UC-01.5, UC-06.4 – UC-06.6)
// Хаяг: /listing/12  → ID = 12
const listingId = Number(location.pathname.split('/').pop()) ||
  Number(new URLSearchParams(location.search).get('id'));

const detail = document.getElementById('detail');
const msgEl = document.getElementById('msg');

async function load() {
  let l;
  try {
    l = await api('/api/listings/' + listingId);
  } catch (err) {
    detail.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
    return;
  }
  const loggedIn = Auth.isLoggedIn();

  // Холбоо барих хэсэг: нэвтэрсэн хэрэглэгчид утас харагдана (NFR-16)
  let contact;
  if (l.is_owner) {
    contact = '<p>Энэ бол таны зар.</p>';
  } else if (loggedIn) {
    contact = `<p>👤 ${escapeHtml(l.author_name)}</p>
      ${l.author_phone ? `<p>📞 <a href="tel:${escapeHtml(l.author_phone)}">${escapeHtml(l.author_phone)}</a></p>` : ''}`;
  } else {
    contact = '<p><a href="/login.html">Нэвтэрч</a> холбоо барих мэдээлэл харах, хариу бичнэ үү.</p>';
  }

  detail.innerHTML = `
    <div>
      ${l.photo ? `<img class="detail-photo" src="${escapeHtml(l.photo)}" alt="">` : ''}
      <div class="card">
        <span class="tag tag-${l.type}">${LABELS.type[l.type]}</span>
        <span class="tag tag-status">${LABELS.status[l.status]}</span>
        <h2>${escapeHtml(l.species)}${l.color ? ', ' + escapeHtml(l.color) : ''}</h2>
        <dl class="info">
          ${l.features ? `<dt>Онцлог шинж</dt><dd>${escapeHtml(l.features)}</dd>` : ''}
          <dt>Байршил</dt><dd>${escapeHtml(l.location)}</dd>
          <dt>${l.type === 'lost' ? 'Алга болсон' : 'Олдсон'} огноо</dt><dd>${formatDate(l.event_date)}</dd>
          ${l.description ? `<dt>Тайлбар</dt><dd>${escapeHtml(l.description).replace(/\n/g, '<br>')}</dd>` : ''}
        </dl>
        ${l.lat ? '<div id="map" class="map map-small"></div><p class="hint">Ойролцоо бүсийг харуулсан.</p>' : ''}
      </div>
    </div>
    <div>
      <div class="card">
        <h3>Холбоо барих</h3>
        ${contact}
        <div class="actions">
          <button class="btn btn-outline btn-small" id="share-btn">🔗 Холбоос хуулах</button>
          <a class="btn btn-outline btn-small" target="_blank" rel="noopener"
             href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(location.origin + '/listing/' + l.id)}">Facebook-д хуваалцах</a>
          <a class="btn btn-outline btn-small" href="/poster.html?id=${l.id}">🖨 QR постер</a>
        </div>
        ${loggedIn && !l.is_owner ? `<div class="actions"><button class="btn btn-outline btn-small" id="report-btn">⚠ Зохисгүй зар мэдээлэх</button></div>` : ''}
      </div>
      ${l.is_owner ? ownerPanel(l) : ''}
      ${loggedIn ? '<div class="card"><h3 id="replies-title">Хариу</h3><div id="replies"></div>' + (l.is_owner ? '' : replyForm()) + '</div>' : ''}
    </div>`;

  // Газрын зураг: ойролцоо бүсийг тойргоор
  if (l.lat) {
    const map = createMap('map', [l.lat, l.lng], 14);
    L.circle([l.lat, l.lng], { radius: 500, color: '#e8772e' }).addTo(map);
  }

  bindEvents(l);
  if (loggedIn) loadReplies();
}

// Зарын эзэнд харагдах удирдлага (UC-06.4, UC-06.5)
function ownerPanel(l) {
  const options = ['active', 'found', 'returned', 'closed']
    .map((s) => `<option value="${s}" ${s === l.status ? 'selected' : ''}>${LABELS.status[s]}</option>`)
    .join('');
  return `
    <div class="card">
      <h3>Зарын удирдлага</h3>
      ${l.status === 'hidden' ? '<p class="message error">Энэ зарыг админ нуусан байна.</p>' : `
      <div class="form-group"><label for="status-select">Төлөв</label>
        <select id="status-select">${options}</select></div>`}
      <div class="actions">
        <a class="btn btn-small" href="/listing-form.html?id=${l.id}">✏ Засах</a>
        <button class="btn btn-danger btn-small" id="delete-btn">🗑 Устгах</button>
      </div>
    </div>`;
}

function replyForm() {
  return `
    <form id="reply-form" style="margin-top:12px">
      <div class="form-group"><textarea id="reply-text" rows="3" maxlength="1000" placeholder="Жишээ: Энэ амьтныг 3-р хорооллын ойролцоо харсан..."></textarea></div>
      <button class="btn btn-small" type="submit">Хариу илгээх</button>
    </form>`;
}

async function loadReplies() {
  const box = document.getElementById('replies');
  if (!box) return;
  const data = await api(`/api/listings/${listingId}/replies`);
  document.getElementById('replies-title').textContent = data.is_owner ? `Ирсэн хариунууд (${data.items.length})` : 'Миний илгээсэн хариу';
  box.innerHTML = data.items.length
    ? data.items.map((r) => `
        <div class="reply">
          <strong>${escapeHtml(r.author_name)}</strong>
          <span class="meta"> · ${new Date(r.created_at).toLocaleString('mn-MN')}</span>
          ${data.is_owner ? `<div class="meta">📞 ${escapeHtml(r.author_phone || '-')} · ✉ ${escapeHtml(r.author_email)}</div>` : ''}
          <div>${escapeHtml(r.message)}</div>
        </div>`).join('')
    : '<p class="meta">Хариу алга.</p>';
}

function bindEvents(l) {
  document.getElementById('share-btn').addEventListener('click', async () => {
    await navigator.clipboard.writeText(location.origin + '/listing/' + l.id);
    showMessage(msgEl, 'Холбоос хуулагдлаа.', 'success');
  });

  const reportBtn = document.getElementById('report-btn');
  if (reportBtn) {
    reportBtn.addEventListener('click', async () => {
      const reason = prompt('Яагаад зохисгүй гэж үзэж байна вэ?');
      if (!reason) return;
      try {
        const data = await api('/api/reports', 'POST', { target_type: 'listing', target_id: l.id, reason });
        showMessage(msgEl, data.message, 'success');
      } catch (err) { showMessage(msgEl, err.message); }
    });
  }

  const statusSelect = document.getElementById('status-select');
  if (statusSelect) {
    statusSelect.addEventListener('change', async (e) => {
      try {
        await api(`/api/listings/${l.id}/status`, 'PATCH', { status: e.target.value });
        showMessage(msgEl, 'Төлөв шинэчлэгдлээ.', 'success');
      } catch (err) { showMessage(msgEl, err.message); }
    });
  }

  const deleteBtn = document.getElementById('delete-btn');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      if (!confirm('Энэ зарыг устгах уу?')) return;
      try {
        await api('/api/listings/' + l.id, 'DELETE');
        location.href = '/my-listings.html';
      } catch (err) { showMessage(msgEl, err.message); }
    });
  }

  const form = document.getElementById('reply-form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const data = await api(`/api/listings/${l.id}/replies`, 'POST', { message: document.getElementById('reply-text').value });
        form.reset();
        showMessage(msgEl, data.message, 'success');
        loadReplies();
      } catch (err) { showMessage(msgEl, err.message); }
    });
  }
}

load();
