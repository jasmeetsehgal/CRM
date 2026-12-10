// The customer listings page: search and filter the properties published to the website.
(function () {
  'use strict';
  const S = window.Site;
  const PAGE_SIZE = 12;
  let page = 1;
  let total = 0;

  const form = document.getElementById('filters');
  const results = document.getElementById('results');
  const countEl = document.getElementById('count');

  function filterParams() {
    const fd = Object.fromEntries(new FormData(form));
    return { ...fd, page, limit: PAGE_SIZE };
  }

  function card(p) {
    const type = S.LABELS[p.propertyType] || p.propertyType;
    const price = p.listingType === 'lease' ? `${S.money(p.price / 52)} / week` : S.money(p.price);
    return `
      <article class="card">
        <div class="price">${S.esc(price)}</div>
        <a class="title" href="/website/property.html?id=${encodeURIComponent(p._id)}">${S.esc(p.address)}</a>
        <div>${S.esc(p.suburb)} NSW ${S.esc(p.postcode)}</div>
        <div class="muted">${p.bedrooms} bed · ${p.bathrooms} bath · ${p.parking} car · ${S.esc(type)}${p.listingType === 'lease' ? ' · for rent' : ' · for sale'}</div>
      </article>`;
  }

  async function load() {
    const params = S.cleanParams(filterParams());
    const res = await fetch(`/api/public/properties?${params}`);
    const body = await res.json();
    if (!res.ok) { countEl.textContent = body.error || 'Could not load homes.'; return; }
    total = body.total;
    results.innerHTML = body.data.map(card).join('') || '<p>No homes match your search. Try widening the price or suburb.</p>';
    countEl.textContent = `${total} ${total === 1 ? 'home' : 'homes'} found`;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    document.getElementById('pageLabel').textContent = `Page ${page} of ${pages}`;
    document.getElementById('prev').disabled = page <= 1;
    document.getElementById('next').disabled = page >= pages;
  }

  async function loadSuburbs() {
    const res = await fetch('/api/public/properties?limit=100');
    const body = await res.json();
    const names = [...new Set(body.data.map((p) => p.suburb))].sort();
    document.getElementById('suburbs').innerHTML = names.map((n) => `<option value="${S.esc(n)}"></option>`).join('');
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); page = 1; load(); });
  document.getElementById('clearFilters').addEventListener('click', () => { form.reset(); page = 1; load(); });
  document.getElementById('prev').addEventListener('click', () => { if (page > 1) { page -= 1; load(); } });
  document.getElementById('next').addEventListener('click', () => { page += 1; load(); });
  document.getElementById('enquiry').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = document.getElementById('enquiryMsg');
    const result = await S.sendEnquiry(e.target);
    out.textContent = result.message;
    out.className = `msg ${result.ok ? 'ok' : 'error'}`;
    if (result.ok) e.target.reset();
  });

  load();
  loadSuburbs();
})();
