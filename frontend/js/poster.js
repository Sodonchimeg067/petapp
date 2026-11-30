// A4 хэвлэх постер, QR кодтой (UC-06.6)
const id = new URLSearchParams(location.search).get('id');

async function load() {
  const l = await api('/api/listings/' + id);
  document.getElementById('back-link').href = '/listing/' + l.id;
  const title = l.type === 'lost' ? 'АЛГА БОЛСОН' : 'ОЛДСОН';
  // Постер дээр утас харуулахын тулд нэвтэрсэн байх шаардлагатай
  const phone = l.author_phone || '';

  document.getElementById('poster').innerHTML = `
    <h1 class="${l.type}">${title}</h1>
    <h2>${escapeHtml(l.species)}${l.color ? ', ' + escapeHtml(l.color) : ''}</h2>
    ${l.photo ? `<img class="photo" src="${escapeHtml(l.photo)}" alt="">` : ''}
    <div class="info">
      ${l.features ? `<p><b>Онцлог:</b> ${escapeHtml(l.features)}</p>` : ''}
      <p><b>Байршил:</b> ${escapeHtml(l.location)}</p>
      <p><b>Огноо:</b> ${formatDate(l.event_date)}</p>
      ${l.description ? `<p>${escapeHtml(l.description)}</p>` : ''}
    </div>
    <div class="bottom">
      <div class="contact">${phone ? '📞 ' + escapeHtml(phone) : 'Дэлгэрэнгүйг QR кодоор'}</div>
      <div>
        <img class="qr" src="/api/listings/${l.id}/qr" alt="QR">
        <div>Уншуулж зарыг үзнэ үү</div>
      </div>
    </div>`;
}

document.getElementById('print-btn').addEventListener('click', () => window.print());
load().catch((err) => { document.getElementById('poster').textContent = err.message; });
