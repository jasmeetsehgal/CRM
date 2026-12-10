(function () {
  'use strict';
  const L = window.StaffLib;
  const { esc, money, when, ENDPOINTS, SECTIONS } = L;
  const TOKEN_KEY = 'crmStaffToken'; // sessionStorage: cleared when the tab closes
  const $ = (id) => document.getElementById(id);

  const state = { token: sessionStorage.getItem(TOKEN_KEY) || '', agent: null, properties: [] };

  // One place for every API call. A 401 ends the session.
  async function api(endpoint, params = {}, body) {
    const def = ENDPOINTS[endpoint];
    const url = L.fillPath(def.path, params) + (def.method === 'GET' ? L.buildQuery(params.query) : '');
    const headers = { Accept: 'application/json' };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, { method: def.method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && state.token) { signOut('Your session has ended. Please sign in again.'); throw new Error('Signed out'); }
    if (!res.ok) throw new Error(L.errorMessage(data, `Request failed (${res.status})`));
    return data;
  }

  function status(text, kind) {
    const el = $('status');
    el.textContent = text || '';
    el.className = `msg ${kind || ''}`;
  }

  function signedIn(agent) {
    state.agent = agent;
    $('who').textContent = `${agent.name}${agent.role ? ' · ' + agent.role : ''}`;
    $('signout').classList.remove('hidden');
    $('signin').classList.add('hidden');
    $('app').classList.remove('hidden');
    renderNav();
    route();
  }

  function signOut(message) {
    const token = state.token;
    state.token = '';
    state.agent = null;
    sessionStorage.removeItem(TOKEN_KEY);
    $('who').textContent = '';
    $('signout').classList.add('hidden');
    $('app').classList.add('hidden');
    $('signin').classList.remove('hidden');
    $('signinMsg').textContent = message || '';
    if (token) fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  }

  async function signIn(event) {
    event.preventDefault();
    const form = new FormData($('signinForm'));
    const msg = $('signinMsg');
    msg.textContent = '';
    try {
      const apiKey = String(form.get('apiKey') || '').trim();
      if (apiKey) {
        state.token = apiKey;
      } else {
        const data = await fetch(ENDPOINTS.login.path, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
        }).then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }));
        if (!data.ok) throw new Error(data.body.error || 'Sign in failed');
        state.token = data.body.token;
      }
      // Checked directly, not through api(), so a wrong key shows its message here instead of ending a session.
      const meRes = await fetch(ENDPOINTS.me.path, { headers: { Authorization: `Bearer ${state.token}` } });
      const me = await meRes.json().catch(() => ({}));
      if (!meRes.ok) throw new Error(me.error || 'Invalid API key or session');
      sessionStorage.setItem(TOKEN_KEY, state.token);
      $('signinForm').reset();
      signedIn(me);
    } catch (err) {
      state.token = '';
      msg.textContent = err.message;
    }
  }

  function renderNav() {
    $('nav').innerHTML = SECTIONS.map((s) => `<button type="button" data-section="${s.id}">${esc(s.label)}</button>`).join('');
  }

  function currentSection() {
    const id = location.hash.replace('#', '');
    return SECTIONS.some((s) => s.id === id) ? id : SECTIONS[0].id;
  }

  function route() {
    if (!state.agent) return;
    const id = currentSection();
    for (const b of $('nav').querySelectorAll('button')) {
      b.setAttribute('aria-current', b.dataset.section === id ? 'page' : 'false');
    }
    status('Loading…');
    const render = views[id];
    return Promise.resolve(render())
      .then((html) => { $('view').innerHTML = html; status(''); applyFlash(); })
      .catch((err) => { if (err.message !== 'Signed out') status(err.message, 'error'); });
  }

  // A success message has to survive the re-render that follows it, so it is kept and shown after the view is drawn.
  function flash(key, text, ok) { state.flash = { key, text, ok }; }
  function applyFlash() {
    const f = state.flash;
    state.flash = null;
    const el = f && document.querySelector(`[data-msg="${f.key}"]`);
    if (el) { el.textContent = f.text; el.className = `msg ${f.ok ? 'ok' : 'error'}`; }
  }

  // Calendar sync panel: Google and Outlook connect, disconnect and status. iCloud uses a read-only feed link.
  function syncPanel(conn) {
    const names = { google: 'Google Calendar', outlook: 'Outlook Calendar' };
    const rows = conn.data.filter((c) => c.provider !== 'icloud').map((c) => {
      let state;
      if (!c.enabled) state = 'Not configured on this server';
      else if (!c.connected && conn.demo) state = 'Not connected (demo sandbox, no real account)';
      else if (c.connected) state = (conn.demo ? 'Connected (demo)' : 'Connected') + (c.lastSyncedAt ? ', last synced ' + when(c.lastSyncedAt) : '');
      else state = 'Not connected';
      if (c.lastError) state += '. Last error: ' + c.lastError;
      const action = c.connected
        ? `<button class="ghost" type="button" data-action="sync-disconnect" data-provider="${c.provider}">Disconnect</button>`
        : `<button class="ghost" type="button" data-action="sync-connect" data-provider="${c.provider}"${c.enabled ? '' : ' disabled'}>Connect</button>`;
      return `<tr><td>${names[c.provider]}</td><td>${esc(state)}</td><td>${action}</td></tr>`;
    }).join('');
    return `
      <section class="panel">
        <h2>Calendar sync ${conn.demo ? '<span class="badge">DEMO MODE</span>' : ''}</h2>
        ${conn.demo ? '<p class="msg"><strong>Demo mode:</strong> connections and events stay on this server. Google and Outlook are never contacted.</p>' : ''}
        <p class="muted">Your CRM calendar is pushed to the calendars below. Sync is one way, from the CRM to the provider.${conn.tokenKeyConfigured ? '' : ' Connecting needs CALENDAR_TOKEN_KEY on the server.'}</p>
        <table><thead><tr><th>Calendar</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>
        <div class="row"><button class="ghost" type="button" data-action="sync-now">Sync now</button></div>
        <h3>Apple Calendar (iCloud)</h3>
        <p class="muted">Create a private link and add it in Calendar on your Mac or iPhone as a subscribed calendar. Creating a new link stops the old one working.</p>
        <button type="button" data-action="feed-create">Create my calendar link</button>
        <div id="feedBox"></div>
      </section>`;
  }

  // 3D view editor: paste a Matterport or similar https link, or use the built-in demo 360 sample.
  function tourPanel(p) {
    const url = p.virtualTourUrl || '';
    const preview = url
      ? `<iframe title="3D view of ${esc(p.address)}" src="${esc(url)}" style="width:100%;height:340px;border:1px solid #B9E4F7;border-radius:8px" loading="lazy"></iframe>`
      : '<p class="muted">No 3D view yet.</p>';
    return `
      <section class="panel" style="margin-top:1rem">
        <h2>3D view: ${esc(p.address)}</h2>
        <p class="muted">Use an https link from a 3D tour provider, or the demo 360 sample (sample artwork, not a real scan).</p>
        <div class="form-grid">
          <label>3D view link <input id="tourUrl" type="text" value="${esc(url)}" placeholder="https://… or /demo/panorama.html"></label>
          <button type="button" data-action="tour-save">Save 3D view</button>
          <button type="button" class="ghost" data-action="tour-demo">Use demo 360 sample</button>
        </div>
        ${preview}
      </section>`;
  }

  function feedBox(out) {
    return `
      <div class="form-grid" style="margin-top:.6rem">
        <label>Subscribe URL <input id="feedUrl" readonly value="${esc(out.webcalUrl)}"></label>
        <button class="ghost" type="button" data-action="copy-link" data-target="feedUrl">Copy link</button>
      </div>
      <p class="muted">${esc(out.note)}</p>`;
  }

  // Each view returns HTML. Event handlers are attached once, in the delegated listeners below.
  const views = {
    async dashboard() {
      const [alerts, props, leads, buyers] = await Promise.all([
        api('alerts', { query: { hours: 48 } }),
        api('properties', { query: { limit: 1 } }),
        api('leads', { query: { limit: 1, status: 'new' } }),
        api('buyers', { query: { limit: 1 } }),
      ]);
      const list = (items, cls = '') => (items.length
        ? `<ul class="${cls}">${items.map((e) => `<li>${esc(when(e.startsAt))} · ${esc(e.title)}${e.location ? ' · ' + esc(e.location) : ''}</li>`).join('')}</ul>`
        : '<p class="muted">None.</p>');
      return `
        <div class="grid-cards">
          <div class="stat"><span class="muted">Properties</span><b>${props.total}</b></div>
          <div class="stat"><span class="muted">New leads</span><b>${leads.total}</b></div>
          <div class="stat"><span class="muted">Buyers</span><b>${buyers.total}</b></div>
        </div>
        <section class="panel alert">
          <h2>Calendar alerts</h2>
          <h3>Overdue follow-ups</h3>${list(alerts.overdueFollowUps, 'overdue')}
          <h3>Follow-ups due in the next ${alerts.windowHours} hours</h3>${list(alerts.followUpsDue)}
          <h3>Appointments in the next ${alerts.windowHours} hours</h3>${list(alerts.upcomingAppointments)}
        </section>`;
    },

    async properties() {
      const [data, portal] = await Promise.all([api('properties', { query: { limit: 50 } }), api('portalStatus')]);
      state.portalDemo = Boolean(portal.demo);
      state.properties = data.data;
      const rows = data.data.map((p) => `
        <tr>
          <td><strong>${esc(p.address)}</strong><br><span class="muted">${esc(p.suburb)} NSW ${esc(p.postcode)}</span></td>
          <td>${esc(p.listingType)} · ${esc(p.propertyType)}</td>
          <td>${money(p.price)}</td>
          <td>${p.bedrooms} bed · ${p.bathrooms} bath · ${p.parking} car</td>
          <td><span class="badge">${esc(p.status)}</span></td>
          <td><label class="inline"><input type="checkbox" data-action="website-toggle" data-id="${esc(p._id)}"${p.isPublic ? ' checked' : ''}> Show on website</label></td>
          <td><button class="ghost" type="button" data-action="tour-open" data-id="${esc(p._id)}">3D view</button>${p.virtualTourUrl ? ' <span class="badge">3D</span>' : ''}</td>
          <td><button class="ghost" type="button" data-action="portal-publish" data-id="${esc(p._id)}"${portal.ready ? '' : ' disabled'} title="${esc(portal.message)}">Publish to realestate.com.au</button>
            <div class="muted">${p.portal && p.portal.status === 'published' ? 'Live' + (portal.demo ? ' (demo)' : '') : (p.portal && p.portal.status ? 'Status: ' + esc(p.portal.status) : (portal.ready ? 'Not published' : 'Off'))}</div>${p.portal && p.portal.url ? `<a href="${esc(p.portal.url)}" target="_blank" rel="noopener">Open ${portal.demo ? 'demo ' : ''}listing</a>` : ''}</td>
          <td><button class="ghost" type="button" data-action="property-matches" data-id="${esc(p._id)}">Buyer matches</button></td>
        </tr>`).join('');
      return `
        <section class="panel">
          <h2>Properties (${data.total})</h2>
          <p class="muted"><strong>realestate.com.au:</strong> ${esc(portal.message)}</p>
          <table><thead><tr><th>Address</th><th>Type</th><th>Price</th><th>Size</th><th>Status</th><th>Website</th><th>realestate.com.au</th><th>3D view</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="9">No properties yet.</td></tr>'}</tbody></table>
          <div id="tourPanel"></div>
          <div id="propertyMatches"></div>
        </section>
        <section class="panel">
          <h2>Add a property</h2>
          <form id="propertyForm" class="form-grid" data-form="property">
            <label>Address <input name="address" required></label>
            <label>Suburb <input name="suburb" required></label>
            <label>Postcode <input name="postcode" required pattern="\\d{4}"></label>
            <label>Listing type <select name="listingType"><option value="sale">For sale</option><option value="lease">For rent</option></select></label>
            <label>Property type <select name="propertyType">${L.PROPERTY_TYPES.map((t) => `<option value="${t}">${t}</option>`).join('')}</select></label>
            <label>Price (AUD) <input name="price" type="number" min="1" required></label>
            <label>Bedrooms <input name="bedrooms" type="number" min="0" value="0"></label>
            <label>Bathrooms <input name="bathrooms" type="number" min="0" value="0"></label>
            <label>Parking <input name="parking" type="number" min="0" value="0"></label>
            <label>Description <textarea name="description" rows="2"></textarea></label>
            <label>3D view link (optional) <input name="virtualTourUrl" placeholder="https://… or /demo/panorama.html"></label>
            <button type="submit">Save property</button>
          </form>
          <p class="msg" data-msg="property"></p>
        </section>`;
    },

    async leads() {
      const data = await api('leads', { query: { limit: 50 } });
      const rows = data.data.map((l) => `
        <tr>
          <td><strong>${esc(l.name)}</strong><br><span class="muted">${esc(l.email)}${l.phone ? ' · ' + esc(l.phone) : ''}</span></td>
          <td>${l.property ? esc(l.property.address) : '<span class="muted">General enquiry</span>'}</td>
          <td>${esc(l.intent)}</td>
          <td>${l.score !== undefined ? esc(l.score) : '–'}</td>
          <td><select data-action="lead-status" data-id="${esc(l._id)}">${L.LEAD_STATUSES.map((s) => `<option value="${s}"${s === l.status ? ' selected' : ''}>${s}</option>`).join('')}</select></td>
          <td><input data-note="${esc(l._id)}" placeholder="Add a note" aria-label="Note for ${esc(l.name)}"> <button class="ghost" type="button" data-action="lead-note" data-id="${esc(l._id)}">Save note</button></td>
        </tr>`).join('');
      return `
        <section class="panel">
          <h2>Leads (${data.total})</h2>
          <table><thead><tr><th>Contact</th><th>Property</th><th>Intent</th><th>Score</th><th>Status</th><th>Note</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6">No leads yet.</td></tr>'}</tbody></table>
          <p class="msg" data-msg="lead"></p>
        </section>`;
    },

    async buyers() {
      const data = await api('buyers', { query: { limit: 50 } });
      const rows = data.data.map((b) => `
        <tr>
          <td><strong>${esc(b.name)}</strong><br><span class="muted">${esc(b.email)}</span></td>
          <td>${esc(b.intent)}</td>
          <td>${money(b.minPrice)} – ${money(b.maxPrice)}</td>
          <td>${esc((b.suburbs || []).join(', ')) || '<span class="muted">Any</span>'}</td>
          <td>${esc(b.financeStatus)}</td>
          <td><button class="ghost" type="button" data-action="buyer-matches" data-id="${esc(b._id)}">Property matches</button></td>
        </tr>`).join('');
      return `
        <section class="panel">
          <h2>Buyers (${data.total})</h2>
          <table><thead><tr><th>Buyer</th><th>Intent</th><th>Budget</th><th>Suburbs</th><th>Finance</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6">No buyers yet.</td></tr>'}</tbody></table>
          <div id="buyerMatches"></div>
        </section>
        <section class="panel">
          <h2>Add a buyer</h2>
          <form class="form-grid" data-form="buyer">
            <label>Name <input name="name" required></label>
            <label>Email <input name="email" type="email" required></label>
            <label>Phone <input name="phone"></label>
            <label>Intent <select name="intent"><option value="buy">Buy</option><option value="rent">Rent</option></select></label>
            <label>Min price <input name="minPrice" type="number" min="0"></label>
            <label>Max price <input name="maxPrice" type="number" min="0"></label>
            <label>Min bedrooms <input name="minBedrooms" type="number" min="0" value="0"></label>
            <label>Suburbs (comma separated) <input name="suburbs"></label>
            <label>Finance <select name="financeStatus"><option value="none">Not sure yet</option><option value="pre_approved">Pre-approved</option><option value="cash">Cash buyer</option><option value="subject_to_finance">Subject to finance</option></select></label>
            <button type="submit">Save buyer</button>
          </form>
          <p class="msg" data-msg="buyer"></p>
        </section>`;
    },

    async inspections() {
      const [data, props] = await Promise.all([api('inspections', { query: { limit: 50 } }), api('properties', { query: { limit: 100 } })]);
      const rows = data.data.map((i) => `
        <tr><td>${esc(when(i.startsAt))} – ${esc(when(i.endsAt).split(', ').pop())}</td><td>${esc(i.property && i.property.address ? i.property.address : i.property)}</td><td>${(i.attendees || []).length} check-ins</td></tr>`).join('');
      return `
        <section class="panel">
          <h2>Open for inspection</h2>
          <table><thead><tr><th>When</th><th>Property</th><th>Attendees</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="3">No inspections scheduled.</td></tr>'}</tbody></table>
        </section>
        <section class="panel">
          <h2>Schedule an inspection</h2>
          <form class="form-grid" data-form="inspection">
            <label>Property <select name="propertyId">${props.data.map((p) => `<option value="${esc(p._id)}">${esc(p.address)}</option>`).join('')}</select></label>
            <label>Starts <input name="startsAt" type="datetime-local" required></label>
            <label>Ends <input name="endsAt" type="datetime-local" required></label>
            <button type="submit">Schedule</button>
          </form>
          <p class="msg" data-msg="inspection"></p>
        </section>`;
    },

    async commissions() {
      const me = await api('me');
      const data = await api('commissions', { id: me.id });
      const rows = data.deals.map((d) => `
        <tr><td>${d.property ? esc(d.property.address) : '–'}</td><td>${esc(d.type)}</td><td>${money(d.price)}</td><td>${esc(d.roles.join(', '))}</td><td>${money(d.amount)}</td></tr>`).join('');
      return `
        <div class="grid-cards">
          <div class="stat"><span class="muted">Total commission</span><b>${money(data.total)}</b></div>
          <div class="stat"><span class="muted">As listing agent</span><b>${money(data.byRole.listing)}</b></div>
          <div class="stat"><span class="muted">As selling agent</span><b>${money(data.byRole.selling)}</b></div>
          <div class="stat"><span class="muted">As managing agent</span><b>${money(data.byRole.manager)}</b></div>
        </div>
        <section class="panel">
          <h2>Your deals</h2>
          <table><thead><tr><th>Property</th><th>Type</th><th>Price</th><th>Your role</th><th>Your share</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="5">No closed deals yet.</td></tr>'}</tbody></table>
        </section>`;
    },

    async calendar() {
      const [data, conn] = await Promise.all([api('calendarEvents'), api('calendarConnections')]);
      state.calendarDemo = Boolean(conn.demo);
      const items = data.data || data;
      const rows = items.map((e) => `
        <tr>
          <td>${esc(when(e.startsAt))}</td><td>${esc(e.kind === 'follow_up' ? 'Follow-up' : 'Appointment')}</td>
          <td>${esc(e.title)}${e.location ? '<br><span class="muted">' + esc(e.location) + '</span>' : ''}</td>
          <td><span class="badge">${esc(e.status)}</span></td>
          <td>${Object.entries(e.remoteIds || {}).filter(([, id]) => id).map(([p, id]) => `<span class="badge">${esc(p)}${String(id).startsWith('demo-') ? ' (demo)' : ''}</span>`).join(' ') || '<span class="muted">Not synced</span>'}</td>
          <td>${e.status === 'scheduled' ? `<button class="ghost" type="button" data-action="event-cancel" data-id="${esc(e._id)}">Cancel</button>` : ''}</td>
        </tr>`).join('');
      return `
        ${syncPanel(conn)}
        <section class="panel">
          <h2>Calendar</h2>
          <table><thead><tr><th>When</th><th>Kind</th><th>Title</th><th>Status</th><th>Synced to</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6">Nothing scheduled in this window.</td></tr>'}</tbody></table>
          <p class="msg" data-msg="event"></p>
        </section>
        <section class="panel">
          <h2>Add to calendar</h2>
          <form class="form-grid" data-form="event">
            <label>Kind <select name="kind"><option value="appointment">Appointment</option><option value="follow_up">Follow-up</option></select></label>
            <label>Title <input name="title" required></label>
            <label>Starts <input name="startsAt" type="datetime-local" required></label>
            <label>Ends <input name="endsAt" type="datetime-local" required></label>
            <label>Location <input name="location"></label>
            <button type="submit">Add</button>
          </form>
        </section>`;
    },
  };

  // Reads a form into a plain object, skipping blank optional fields.
  function formData(form) {
    const out = {};
    for (const [key, value] of new FormData(form).entries()) {
      if (String(value).trim() === '') continue;
      out[key] = value;
    }
    return out;
  }

  function report(form, text, ok) {
    const el = form.parentElement.querySelector(`[data-msg="${form.dataset.form}"]`);
    if (el) { el.textContent = text; el.className = `msg ${ok ? 'ok' : 'error'}`; }
  }

  async function submitForm(form) {
    const kind = form.dataset.form;
    const f = formData(form);
    try {
      if (kind === 'property') {
        ['price', 'bedrooms', 'bathrooms', 'parking'].forEach((k) => { if (f[k] !== undefined) f[k] = Number(f[k]); });
        f.postcode = String(f.postcode);
        await api('propertyCreate', {}, f);
        flash(kind, 'Property saved.', true);
      } else if (kind === 'buyer') {
        ['minPrice', 'maxPrice', 'minBedrooms'].forEach((k) => { if (f[k] !== undefined) f[k] = Number(f[k]); });
        f.suburbs = L.splitList(f.suburbs);
        await api('buyerCreate', {}, f);
        flash(kind, 'Buyer saved.', true);
      } else if (kind === 'inspection') {
        await api('inspectionCreate', {}, { propertyId: f.propertyId, startsAt: L.toIso(f.startsAt), endsAt: L.toIso(f.endsAt) });
        flash(kind, 'Inspection scheduled.', true);
      } else if (kind === 'event') {
        await api('calendarCreate', {}, { kind: f.kind, title: f.title, startsAt: L.toIso(f.startsAt), endsAt: L.toIso(f.endsAt), location: f.location || '' });
        flash(kind, 'Added to your calendar.', true);
      }
      route();
    } catch (err) {
      if (err.message !== 'Signed out') report(form, err.message, false);
    }
  }

  async function showMatches(action, id) {
    const isProperty = action === 'property-matches';
    const target = $(isProperty ? 'propertyMatches' : 'buyerMatches');
    target.innerHTML = '<p class="muted">Finding matches…</p>';
    const data = await api(isProperty ? 'propertyMatches' : 'buyerMatches', { id });
    const rows = data.data.map((m) => {
      const other = isProperty ? m.buyer : m.property;
      const label = isProperty ? `${esc(other.name)} (${esc(other.intent)})` : `${esc(other.address)}, ${esc(other.suburb)} · ${money(other.price)}`;
      return `<tr><td>${label}</td><td><span class="badge">${esc(m.score)}</span></td><td class="muted">${esc((m.reasons || []).join('; '))}</td></tr>`;
    }).join('');
    target.innerHTML = `<h3>${isProperty ? 'Buyers who match this property' : 'Properties that match this buyer'}</h3>
      <table><thead><tr><th>Match</th><th>Score</th><th>Why</th></tr></thead><tbody>${rows || '<tr><td colspan="3">No matches above the minimum score.</td></tr>'}</tbody></table>`;
  }

  async function onAction(event) {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    try {
      if (action === 'property-matches' || action === 'buyer-matches') {
        await showMatches(action, btn.dataset.id);
      } else if (action === 'lead-note') {
        const note = document.querySelector(`[data-note="${btn.dataset.id}"]`).value.trim();
        if (!note) return;
        await api('leadUpdate', { id: btn.dataset.id }, { note });
        route();
      } else if (action === 'event-cancel') {
        await api('calendarCancel', { id: btn.dataset.id }, {});
        route();
      } else if (action === 'sync-connect') {
        const out = await api('calendarConnect', { provider: btn.dataset.provider });
        window.open(out.authorizeUrl, '_blank', 'noopener');
        status('Finish signing in to ' + btn.dataset.provider + ' in the new tab, then come back and refresh.', 'ok');
      } else if (action === 'sync-disconnect') {
        const out = await api('calendarDisconnect', { provider: btn.dataset.provider }, undefined);
        route().then(() => status(out.note || 'Disconnected.', 'ok'));
      } else if (action === 'sync-now') {
        const out = await api('calendarSync', {}, {});
        const summary = out.results.map((r) => (r.error || r.skipped)
          ? `${r.provider}: ${r.error || r.skipped}`
          : `${r.provider}${state.calendarDemo ? ' (demo)' : ''}: ${r.created} created, ${r.updated} updated, ${r.failed} failed`).join('. ');
        route().then(() => status(summary || 'Nothing to sync. Connect a calendar first.', 'ok'));
      } else if (action === 'feed-create') {
        const out = await api('feedToken', {}, {});
        document.getElementById('feedBox').innerHTML = feedBox(out);
      } else if (action === 'copy-link') {
        const input = document.getElementById(btn.dataset.target);
        input.select();
        if (navigator.clipboard) navigator.clipboard.writeText(input.value).catch(() => {});
        status('Link selected. Copy it with Ctrl+C or Cmd+C if the button did not copy it.', 'ok');
      } else if (action === 'tour-open') {
        const p = state.properties.find((x) => x._id === btn.dataset.id);
        state.tourId = btn.dataset.id;
        document.getElementById('tourPanel').innerHTML = tourPanel(p);
      } else if (action === 'tour-demo') {
        document.getElementById('tourUrl').value = '/demo/panorama.html';
      } else if (action === 'tour-save') {
        const value = document.getElementById('tourUrl').value.trim();
        await api('propertyUpdate', { id: state.tourId }, { virtualTourUrl: value });
        route().then(() => {
          const p = state.properties.find((x) => x._id === state.tourId);
          if (p) document.getElementById('tourPanel').innerHTML = tourPanel(p);
          status(value ? '3D view saved.' : '3D view removed.', 'ok');
        });
      } else if (action === 'portal-publish') {
        const out = await api('portalPublish', { id: btn.dataset.id }, {});
        const live = out.publish.status === 'published';
        const text = live ? `Live on realestate.com.au${state.portalDemo ? ' (demo)' : ''}. Listing ${out.publish.externalId}.` : `realestate.com.au: ${out.publish.status}.`;
        route().then(() => status(text, live ? 'ok' : 'error'));
      }
    } catch (err) {
      if (err.message !== 'Signed out') status(err.message, 'error');
    }
  }

  async function onChange(event) {
    const box = event.target.closest('[data-action="website-toggle"]');
    if (box) {
      try {
        await api('propertyUpdate', { id: box.dataset.id }, { isPublic: box.checked });
        status(box.checked ? 'Shown on the website.' : 'Hidden from the website.', 'ok');
      } catch (err) {
        box.checked = !box.checked;
        if (err.message !== 'Signed out') status(err.message, 'error');
      }
      return;
    }
    const sel = event.target.closest('[data-action="lead-status"]');
    if (!sel) return;
    try {
      await api('leadUpdate', { id: sel.dataset.id }, { status: sel.value });
      status(`Lead moved to ${sel.value}.`, 'ok');
    } catch (err) {
      if (err.message !== 'Signed out') status(err.message, 'error');
    }
  }

  $('signinForm').addEventListener('submit', signIn);
  $('signout').addEventListener('click', () => signOut(''));
  $('nav').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-section]');
    if (!btn) return;
    if (location.hash === '#' + btn.dataset.section) route(); else location.hash = btn.dataset.section;
  });
  window.addEventListener('hashchange', route);
  $('view').addEventListener('submit', (e) => {
    if (e.target.dataset.form) { e.preventDefault(); submitForm(e.target); }
  });
  $('view').addEventListener('click', onAction);
  $('view').addEventListener('change', onChange);

  // Resume a session from this tab, if there is one.
  if (state.token) {
    api('me').then(signedIn).catch(() => signOut(''));
  }
  window.__staff = { state, signOut };
})();
