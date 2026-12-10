// The customer page for one home, with its enquiry form.
(function () {
  'use strict';
  const S = window.Site;
  const id = new URLSearchParams(location.search).get('id') || '';
  const show = (el, on) => document.getElementById(el).classList.toggle('hidden', !on);

  async function load() {
    if (!/^[a-f\d]{24}$/i.test(id)) { show('notFound', true); return; }
    const res = await fetch(`/api/public/properties/${encodeURIComponent(id)}`);
    if (!res.ok) { show('notFound', true); return; }
    const p = await res.json();
    document.title = `${p.address}, ${p.suburb}`;
    const weekly = p.listingType === 'lease' ? ` / week (${S.money(p.price)} / year)` : '';
    document.getElementById('price').textContent = (p.listingType === 'lease' ? S.money(p.price / 52) : S.money(p.price)) + weekly;
    document.getElementById('address').textContent = p.address;
    document.getElementById('place').textContent = `${p.suburb} NSW ${p.postcode}`;
    const type = S.LABELS[p.propertyType] || p.propertyType;
    document.getElementById('facts').textContent = `${p.bedrooms} bedrooms · ${p.bathrooms} bathrooms · ${p.parking} car spaces · ${type}`
      + (p.floorArea ? ` · ${p.floorArea} m²` : '');
    document.getElementById('features').innerHTML = (p.features || []).map((f) => `<li>${S.esc(f)}</li>`).join('');
    document.getElementById('description').textContent = p.description || '';
    if (p.virtualTourUrl) {
      const demo = p.virtualTourUrl.startsWith('/demo/');
      document.getElementById('tourFrame').src = p.virtualTourUrl;
      document.getElementById('tourDemo').classList.toggle('hidden', !demo);
      document.getElementById('tourNote').textContent = demo
        ? 'Sample 360° artwork for demonstration. It is not a scan of this home.'
        : 'Walk through this home in 3D. The tour is hosted by its provider.';
      show('tour', true);
    }
    show('home', true);
    show('enquire', true);
  }

  document.getElementById('enquiry').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = document.getElementById('enquiryMsg');
    const result = await S.sendEnquiry(e.target, { propertyId: id });
    out.textContent = result.message;
    out.className = `msg ${result.ok ? 'ok' : 'error'}`;
    if (result.ok) e.target.reset();
  });

  load().catch(() => show('notFound', true));
})();
