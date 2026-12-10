(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const now = (() => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Istanbul', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23'
    }).formatToParts(new Date()).map(p => [p.type, p.value]));
    const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday);
    return { day, hour: +parts.hour, min: +parts.minute };
  })();
  const SAMPLE = { lat: 40.9903, lng: 29.0275, label: 'Kadıköy merkez (örnek konum)' };
  const km = (a, b) => {
    const R = 6371, r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const fmtKm = d => d < 1 ? `${Math.round(d * 20) * 50} m` : `${d.toLocaleString('tr', { maximumFractionDigits: 1 })} km`;
  const locate = () => new Promise(resolve => {
    if (!navigator.geolocation) return resolve({ ...SAMPLE, fallback: 'Tarayıcınız konum vermiyor.' });
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve({ ...SAMPLE, fallback: 'Konum izni verilmedi.' }),
      { timeout: 8000, maximumAge: 300000 });
  });
  const withSample = (pos, list) => {
    if (pos.fallback) return { pos, note: `${pos.fallback} Prototip için ${SAMPLE.label} kullanıldı.` };
    return list.some(x => km(pos, x) < 25)
      ? { pos, note: '' }
      : { pos: SAMPLE, note: `Yakınınızda henüz mekan yok; prototip için ${SAMPLE.label} kullanıldı.` };
  };

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mapsUrl = (v, il) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${v.a} ${v.n} ${il || ''}`.trim())}`;
  const unpack = d => d.V.map(([a, t, c, lat, lng, ek], i) => ({ i: String(i), a, t, c, n: d.C[c] || '', g: [lat, lng], ...(ek || {}) }));
  const PIN_MAX = 4000;
  const vcard = (v, il, L, dist) => {
    const href = v.u || mapsUrl(v, il);
    const ext = v.u ? '' : ' target="_blank" rel="noopener"';
    const li = v.o ? v.o.map(([a, f, y]) => `<li${y ? ' class="yor"' : ''}><span class="t-ad">${esc(a)}</span>${f ? ` <span class="t-f">${f} ₺</span>` : ''}</li>`)
      : (v.z || []).filter(i => L[i]).map(i => `<li class="yor"><span class="t-ad">${esc(L[i].a)}</span></li>`);
    return `<li class="card" data-i="${esc(v.i)}"><a href="${esc(href)}"${ext}><span class="card-line"><span class="card-name">${esc(v.a)}</span>` +
      `<span class="leader" aria-hidden="true"></span>${v.b ? `<span class="band">${v.b}</span>` : ''}</span><span class="card-meta">${esc(v.t)} · ${esc(v.n)}` +
      `${v.m ? '<span class="m-tag">Menülü</span>' : ''}<span class="card-dist" data-dist>${dist != null ? `${fmtKm(dist)} uzakta` : ''}</span></span>` +
      `${v.r ? `<span class="rz-tags">${v.r.map(t => `<span class="rz" data-t="${esc(t[1])}" data-z="${esc(t[2])}" data-u="${esc(t[3])}">${esc(t[0])}</span>`).join('')}</span>` : ''}` +
      `${li.length ? `<ul class="card-top">${li.join('')}</ul>` : ''}` +
      (v.u ? `</a><a class="g-link" href="${esc(mapsUrl(v, il))}" target="_blank" rel="noopener">Google Haritalar’da gör ↗</a></li>` : `<span class="g-link">Google Haritalar’da gör ↗</span></a></li>`);
  };

  const area = $('[data-area]');
  if (area) {
    const il = area.dataset.il, ilce = area.dataset.ilce, ilAd = area.dataset.ilAd;
    const listEl = $('[data-list]', area), count = $('[data-count]', area), empty = $('[data-empty]', area), moreBtn = $('[data-more]', area);
    const svg = $('svg', area), pinsG = $('[data-pins]', area);
    const P = JSON.parse(svg.dataset.proj), R = +svg.dataset.r;
    const nearBtn = $('[data-near-sort]', area), nearNote = $('[data-near-note]', area);
    const lzNote = $('[data-lz-note]');
    const PAGE = 24;
    let all = [], L = {}, shown = PAGE, pos = null, lzSel = null;
    const active = new Set();
    const xy = v => [((v.g[1] - P.minx) * P.k * P.s).toFixed(1), ((P.maxy - v.g[0]) * P.s).toFixed(1)];
    const isStrong = v => !!(lzSel && v.z && v.z.includes(lzSel));
    const isMid = v => !!(lzSel && v.y && v.y.includes(lzSel));
    const rank = v => isStrong(v) ? 2 : isMid(v) ? 1 : 0;
    const sonuc = $('[data-lz-sonuc]');
    const current = () => {
      let arr = all.filter(v => !active.size || active.has(v.t));
      if (lzSel) {
        const t = L[lzSel].t;
        arr = arr.filter(v => rank(v) || t.includes(v.t));
      }
      if (pos || lzSel) {
        arr = arr.map((v, k) => ({ v, k }))
          .sort((a, b) => (rank(b.v) - rank(a.v)) || (pos ? a.v.d - b.v.d : a.k - b.k))
          .map(x => x.v);
      }
      return arr;
    };
    const render = (reset = true) => {
      if (reset) shown = PAGE;
      const arr = current();
      listEl.innerHTML = arr.slice(0, shown).map(v => vcard(v, ilAd, L, pos ? v.d : null)).join('');
      count.textContent = `${arr.length.toLocaleString('tr')} mekan${active.size || lzSel ? ' (filtreli)' : ''}`;
      empty.hidden = arr.length > 0;
      const rest = arr.length - shown;
      moreBtn.hidden = rest <= 0;
      moreBtn.textContent = `${Math.min(PAGE, rest)} mekan daha göster (${rest.toLocaleString('tr')} kaldı)`;
      const pinArr = arr.length > PIN_MAX ? arr.slice(0, PIN_MAX) : arr;
      const capEl = $('[data-pin-cap]', area);
      if (capEl) { capEl.hidden = arr.length <= PIN_MAX; capEl.textContent = `Haritada ilk ${PIN_MAX.toLocaleString('tr')} mekan gösteriliyor; ilçe ya da tür seçerek daraltın.`; }
      pinsG.innerHTML = pinArr.map(v => {
        const [x, y] = xy(v);
        return `<circle data-i="${esc(v.i)}" cx="${x}" cy="${y}" r="${R}"${rank(v) ? ' class="lz"' : ''}/>`;
      }).join('');
    };
    moreBtn.addEventListener('click', () => { shown += PAGE; render(false); });
    $$('.chip', area).forEach(ch => ch.addEventListener('click', () => {
      const t = ch.dataset.tur;
      active.has(t) ? active.delete(t) : active.add(t);
      ch.setAttribute('aria-pressed', active.has(t));
      render();
    }));
    const setLz = id => {
      lzSel = lzSel === id ? null : id;
      $$('[data-lz]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lz === lzSel));
      if (lzSel) {
        const x = L[lzSel];
        const n = all.filter(isStrong).length, m = all.filter(isMid).length;
        const parts = [];
        if (n) parts.push(`adında bu lezzet geçen ${n} mekan`);
        if (m) parts.push(`adında “${esc(x.h)}” geçen ${m} mekan`);
        parts.push(`diğer ${x.t.map(t => t.toLocaleLowerCase('tr')).join(', ')} mekanları`);
        lzNote.innerHTML = `<b>${esc(x.a)}</b> için sıra: ${parts.join(', ardından ')}. ` +
          `<a href="${x.u}">Lezzetin sayfası</a> · <button type="button" class="linkish" data-lz-clear>Filtreyi kaldır</button>`;
        lzNote.hidden = false;
        $('[data-lz-clear]', lzNote).addEventListener('click', () => setLz(lzSel));
      } else {
        lzNote.hidden = true;
      }
      render();
      if (sonuc) {
        if (lzSel) {
          const arr = current();
          const top = arr.slice(0, 6);
          const baslik = rank(arr[0] || {}) ? `${esc(L[lzSel].a)} yiyebileceğiniz yerler` : `${esc(L[lzSel].a)} için bakabileceğiniz yerler`;
          sonuc.innerHTML = `<h3>${baslik}</h3><ul class="cards">${top.map(v => vcard(v, ilAd, L, pos ? v.d : null)).join('')}</ul>` +
            (arr.length > 6 ? `<button type="button" class="more-btn" data-lz-hepsi>Tümünü listede ve haritada gör (${arr.length.toLocaleString('tr')})</button>` : '');
          sonuc.hidden = false;
          const h = $('[data-lz-hepsi]', sonuc);
          if (h) h.addEventListener('click', () => area.scrollIntoView({ behavior: 'smooth', block: 'start' }));
        } else {
          sonuc.hidden = true;
        }
      }
    };
    $$('[data-lz]').forEach(b => b.addEventListener('click', () => setLz(b.dataset.lz)));
    nearBtn.addEventListener('click', async () => {
      nearBtn.setAttribute('aria-busy', 'true');
      const raw = await locate();
      const r = withSample(raw, all.map(v => ({ lat: v.g[0], lng: v.g[1] })));
      pos = r.pos;
      all.forEach(v => { v.d = km(pos, { lat: v.g[0], lng: v.g[1] }); });
      nearNote.textContent = r.note;
      nearNote.hidden = !r.note;
      nearBtn.setAttribute('aria-pressed', 'true');
      nearBtn.removeAttribute('aria-busy');
      render();
    });
    const hot = (id, on) => {
      const c = pinsG.querySelector(`[data-i="${CSS.escape(id)}"]`);
      if (c) {
        c.classList.toggle('hot', on);
        c.setAttribute('r', on ? R * 2.4 : R);
        if (on) pinsG.appendChild(c);
      }
      const card = listEl.querySelector(`[data-i="${CSS.escape(id)}"]`);
      if (card) card.classList.toggle('hot', on);
    };
    listEl.addEventListener('mouseover', ev => { const c = ev.target.closest('.card'); if (c) hot(c.dataset.i, true); });
    listEl.addEventListener('mouseout', ev => { const c = ev.target.closest('.card'); if (c) hot(c.dataset.i, false); });
    pinsG.addEventListener('mouseover', ev => { if (ev.target.dataset.i) hot(ev.target.dataset.i, true); });
    pinsG.addEventListener('mouseout', ev => { if (ev.target.dataset.i) hot(ev.target.dataset.i, false); });
    pinsG.addEventListener('click', ev => {
      const v = all.find(x => x.i === ev.target.dataset.i);
      if (!v) return;
      const a = listEl.querySelector(`[data-i="${CSS.escape(v.i)}"] a`);
      if (a) { a.focus(); a.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      else window.open(v.u || mapsUrl(v, ilAd), v.u ? '_self' : '_blank');
    });
    fetch(`/lezzet-haritasi/harita/veri/${il}.json`).then(r => r.json()).then(d => {
      L = d.L;
      const rows = unpack(d);
      all = ilce ? rows.filter(v => v.c === ilce) : rows;
      const q = new URLSearchParams(location.search).get('lezzet');
      if (q && L[q]) setLz(q); else render();
    });
  }

  const homeNear = $('[data-near-home]');
  if (homeNear) {
    const panel = $('[data-near-panel]');
    homeNear.addEventListener('click', async () => {
      homeNear.setAttribute('aria-busy', 'true');
      const [raw, iller] = await Promise.all([locate(), fetch('/lezzet-haritasi/harita/veri/iller.json').then(r => r.json())]);
      let pos = raw.fallback ? SAMPLE : raw;
      let note = raw.fallback ? `${raw.fallback} Prototip için ${SAMPLE.label} kullanıldı.` : '';
      const inBox = b => pos.lng >= b[0] && pos.lat >= b[1] && pos.lng <= b[2] && pos.lat <= b[3];
      let il = iller.find(x => inBox(x.bb));
      if (!il) {
        pos = SAMPLE;
        note = `Türkiye dışında görünüyorsunuz; prototip için ${SAMPLE.label} kullanıldı.`;
        il = iller.find(x => inBox(x.bb));
      }
      const d = await fetch(`/lezzet-haritasi/harita/veri/${il.s}.json`).then(r => r.json());
      const near = unpack(d).map(v => ({ v, dd: km(pos, { lat: v.g[0], lng: v.g[1] }) })).sort((a, b) => a.dd - b.dd).slice(0, 6);
      const rows = near.map(({ v, dd }) => {
        const href = v.u || mapsUrl(v);
        return `<li><a href="${esc(href)}"${v.u ? '' : ' target="_blank" rel="noopener"'}><span><b>${esc(v.a)}</b><small>${esc(v.t)} · ${esc(v.n)}</small></span><span class="d">${fmtKm(dd)}</span></a></li>`;
      }).join('');
      panel.innerHTML = `<h2>Yakınınızdaki mekanlar</h2>${note ? `<p class="near-note">${note}</p>` : ''}<ol>${rows}</ol><a class="more-link" href="/lezzet-haritasi/harita/${il.s}/">Şehrin tüm mekanları →</a>`;
      panel.hidden = false;
      homeNear.removeAttribute('aria-busy');
    });
  }

  const today = $(`.hours tr[data-day="${now.day}"]`);
  if (today) today.classList.add('today');


  const search = $('[data-search]');
  if (search) {
    const input = $('input', search);
    const list = $('[data-results]', search);
    let idx = null, sel = -1;
    const norm = s => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
    const load = async () => idx || (idx = (await (await fetch('/lezzet-haritasi/harita/arama.json')).json()).map(x => ({ ...x, n: norm(`${x.a} ${x.t} ${x.i} ${x.l}`), k: norm(x.k) })));
    const render = async () => {
      const q = norm(input.value.trim());
      if (q.length < 2) { list.hidden = true; return; }
      const data = await load();
      const words = q.split(/\s+/);
      const hits = data
        .map(x => ({ x, s: words.every(w => x.n.includes(w)) ? (x.n.startsWith(q) ? (x.t === 'Şehir' ? 4 : 3) : x.t === 'Şehir' || x.t === 'İlçe' || x.t === 'Tescilli lezzet' ? 2 : 1) : words.every(w => x.k.includes(w)) ? (x.t === 'Tescilli lezzet' ? 1.5 : 0.5) : 0 }))
        .filter(h => h.s).sort((a, b) => b.s - a.s).slice(0, 8);
      sel = -1;
      list.innerHTML = hits.length
        ? hits.map(({ x }) => `<li><a href="${x.u}"><b>${x.a}</b><span>${x.t === 'Şehir' ? 'Şehir' : x.t === 'İlçe' ? `İlçe · ${x.l}` : x.t === 'Tescilli lezzet' ? `Tescilli lezzet · ${x.l}` : `${x.t} · ${x.i}, ${x.l}`}</span></a></li>`).join('')
        : '<li class="none">Sonuç yok. Bir ilçe ya da yemek adı deneyin.</li>';
      list.hidden = false;
    };
    input.addEventListener('input', render);
    input.addEventListener('focus', render);
    input.addEventListener('keydown', ev => {
      const links = $$('a', list);
      if (!links.length) return;
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        sel = (sel + (ev.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
        links.forEach((l, i) => l.setAttribute('aria-selected', i === sel));
      } else if (ev.key === 'Enter') {
        location.href = (links[sel] || links[0]).href;
      } else if (ev.key === 'Escape') {
        list.hidden = true;
      }
    });
    document.addEventListener('click', ev => { if (!search.contains(ev.target)) list.hidden = true; });
  }

  $$('[data-proto-link]').forEach(a => a.addEventListener('click', ev => {
    ev.preventDefault();
    const label = a.getAttribute('href').startsWith('#qr') ? 'QR menü bağlantısı' : 'Sipariş bağlantısı';
    a.textContent = `Prototip: ${label} Adisyo’dan gelecek`;
  }));

  const form = $('[data-lead]');
  if (form) {
    const msg = $('[data-msg]', form);
    form.addEventListener('submit', ev => {
      ev.preventDefault();
      const bad = $$('[required]', form).filter(f => (f.type === 'checkbox' ? !f.checked : !f.value.trim()));
      $$('[required]', form).forEach(f => f.setAttribute('aria-invalid', bad.includes(f)));
      if (bad.length) {
        msg.className = 'form-msg err';
        msg.textContent = 'Eksik alanlar var: ' + bad.map(f => (f.closest('label').childNodes[0].textContent || 'onay').trim() || 'onay kutusu').join(', ') + '.';
        bad[0].focus();
        return;
      }
      const btn = form.querySelector('button');
      btn.disabled = true;
      const data = Object.fromEntries(new FormData(form));
      data.kaynak = location.pathname;
      fetch('/lezzet-haritasi/harita/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(r => {
          if (r.ok) {
            msg.className = 'form-msg ok';
            msg.textContent = 'Teşekkürler, bilgileriniz bize ulaştı. En kısa sürede sizi arıyoruz.';
            form.reset();
            return;
          }
          if (r.status === 404 || r.status === 405 || r.status === 501) throw new Error('proto');
          throw new Error('fail');
        })
        .catch(err => {
          btn.disabled = false;
          msg.className = err.message === 'proto' ? 'form-msg ok' : 'form-msg err';
          msg.textContent = err.message === 'proto'
            ? 'Prototip: form sunucusu bu ortamda çalışmıyor. Canlıda bilgiler doğrudan CRM’e gider.'
            : 'Gönderilemedi. Lütfen biraz sonra tekrar deneyin.';
        });
    });
  }

  const toast = (el, text) => {
    const t = document.createElement('span');
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.textContent = text;
    el.after(t);
    setTimeout(() => t.remove(), 2600);
  };

  const share = async (btn, url, title) => {
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast(btn, 'Bağlantı kopyalandı');
    } catch (e) {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`, '_blank', 'noopener');
    }
  };

  $$('[data-share]').forEach(b => b.addEventListener('click', () =>
    share(b, location.origin + location.pathname, b.dataset.title || document.title)));

  const lzAcc = $('[data-lz-acc]');
  if (lzAcc && location.hash === '#lezzetler') lzAcc.open = true;
  // rehber rozeti balonu: üzerine gelince ya da dokununca anlamı ve tarihi
  const pop = document.createElement('div');
  pop.className = 'rz-pop';
  pop.setAttribute('role', 'tooltip');
  pop.hidden = true;
  document.body.appendChild(pop);
  let popFor = null, popT = 0;
  const showPop = el => {
    clearTimeout(popT);
    if (popFor === el && !pop.hidden) return;
    popFor = el;
    pop.innerHTML = `<b>${esc(el.textContent)}</b><p>${esc(el.dataset.t)}</p><p class="z">${esc(el.dataset.z)}</p>` +
      (el.dataset.u ? `<a href="${esc(el.dataset.u)}" target="_blank" rel="noopener">Rehberde gör ↗</a>` : '');
    pop.hidden = false;
    const r = el.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    const left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
    const below = r.bottom + 8 + h < innerHeight || r.top < h + 16;
    pop.style.left = `${left + scrollX}px`;
    pop.style.top = `${(below ? r.bottom + 8 : r.top - h - 8) + scrollY}px`;
  };
  const hidePop = (now) => { clearTimeout(popT); popT = setTimeout(() => { pop.hidden = true; popFor = null; }, now ? 0 : 180); };
  const hover = matchMedia('(hover: hover)').matches;
  document.addEventListener('click', ev => {
    const el = ev.target.closest('.rz[data-t]');
    if (el) {
      ev.preventDefault();
      ev.stopPropagation();
      if (popFor === el && !pop.hidden) hidePop(true); else showPop(el);
    } else if (!ev.target.closest('.rz-pop')) hidePop(true);
  }, true);
  if (hover) {
    document.addEventListener('mouseover', ev => {
      const el = ev.target.closest('.rz[data-t]');
      if (el) showPop(el);
      else if (ev.target.closest('.rz-pop')) clearTimeout(popT);
      else if (!pop.hidden) hidePop();
    });
  }
  document.addEventListener('focusin', ev => { const el = ev.target.closest('.rz[data-t]'); if (el) showPop(el); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') hidePop(true); });
  addEventListener('scroll', () => { if (!pop.hidden && !hover) hidePop(true); }, { passive: true });

  const trScroll = $('[data-tr-scroll]');
  if (trScroll && trScroll.scrollWidth > trScroll.clientWidth) trScroll.scrollLeft = (trScroll.scrollWidth - trScroll.clientWidth) * 0.3;
  const rzAcc = $('[data-rz-acc]');
  if (rzAcc && location.hash === '#rehberler') rzAcc.open = true;

  // ---------- lezzet pasaportu (yalnız bu tarayıcıda) ----------
  const PKEY = 'lh_pasaport';
  const readPP = () => { try { return JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) { return {}; } };
  const ppSync = () => {
    const p = readPP(), n = Object.keys(p).length;
    $$('[data-pp-count]').forEach(c => { c.textContent = n; c.hidden = !n; });
    $$('[data-lz-id]').forEach(li => li.classList.toggle('yedi', !!p[li.dataset.lzId]));
    $$('[data-yedim]').forEach(b => {
      const on = !!p[b.dataset.yedim];
      b.setAttribute('aria-pressed', on);
      $('[data-yedim-txt]', b).textContent = on ? '✓ Yedim · pasaportumda' : 'Yedim';
    });
  };
  const writePP = p => { try { localStorage.setItem(PKEY, JSON.stringify(p)); } catch (e) { } ppSync(); };
  ppSync();
  $$('[data-yedim]').forEach(b => b.addEventListener('click', () => {
    const p = readPP(), id = b.dataset.yedim;
    if (p[id]) delete p[id]; else p[id] = new Date().toISOString().slice(0, 10);
    writePP(p);
    if (p[id]) toast(b, 'Pasaportuna eklendi');
  }));

  const pp = $('[data-pasaport]');
  if (pp) {
    fetch('/lezzet-haritasi/harita/veri/lezzetler.json').then(r => r.json()).then(({ L, I }) => {
      const render = () => {
        const p = readPP();
        const ids = Object.keys(p).filter(id => L[id]).sort((a, b) => p[b].localeCompare(p[a]));
        const byIl = {};
        ids.forEach(id => { const s = L[id][1]; (byIl[s] = byIl[s] || []).push(id); });
        const iller = Object.keys(byIl).filter(Boolean);
        $('[data-pp-n]', pp).textContent = ids.length;
        $('[data-pp-il]', pp).textContent = iller.length;
        $('[data-pp-sum]', pp).hidden = !ids.length;
        $('[data-pp-iller-h]', pp).hidden = !ids.length;
        $('[data-pp-items-h]', pp).hidden = !ids.length;
        $('[data-pp-empty]', pp).hidden = !!ids.length;
        const top = Object.entries(I).sort((a, b) => b[1][1] - a[1][1]);
        $('[data-pp-iller]', pp).innerHTML = iller.sort((a, b) => byIl[b].length - byIl[a].length).map(s => {
          const [ad, t] = I[s], k = byIl[s].length;
          return `<li><a href="/lezzet-haritasi/harita/${s}/#lezzetler"><span>${esc(ad)}</span><span class="pp-bar"><i style="width:${Math.max(3, Math.round(k / t * 100))}%"></i></span><b>${k}/${t}</b></a></li>`;
        }).join('');
        $('[data-pp-items]', pp).innerHTML = ids.map(id => {
          const [a, s, u] = L[id];
          return `<li><a href="${u}">${esc(a)}</a><small>${s ? esc(I[s][0]) : 'Türkiye geneli'} · ${p[id].split('-').reverse().join('.')}</small></li>`;
        }).join('');
        const oneri = top.find(([s]) => !byIl[s]);
        const on = $('[data-pp-oneri]', pp);
        on.hidden = !ids.length || !oneri;
        if (oneri) on.innerHTML = `Sıradaki öneri: <a href="/lezzet-haritasi/harita/${oneri[0]}/#lezzetler">${esc(oneri[1][0])}</a>, ${oneri[1][1]} tescilli lezzet, henüz hiçbiri işaretli değil.`;
        $('[data-pp-start]', pp).innerHTML = top.slice(0, 5).map(([s, [ad, t]]) =>
          `<li><a href="/lezzet-haritasi/harita/${s}/#lezzetler"><span>${esc(ad)}</span><b>${t} tescilli lezzet</b></a></li>`).join('');
        return { ids, iller };
      };
      let st = render();
      window.addEventListener('storage', () => { st = render(); });

      const kart = () => {
        const W = 1080, H = 1350, c = document.createElement('canvas');
        c.width = W; c.height = H;
        const g = c.getContext('2d');
        g.fillStyle = '#B93B35'; g.fillRect(0, 0, W, H);
        g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '600 36px "DM Sans", sans-serif';
        g.fillText('LEZZET PASAPORTUM', 90, 150);
        g.fillStyle = '#fff'; g.font = '700 280px "DM Sans", sans-serif';
        g.fillText(String(st.ids.length), 80, 450);
        g.font = '500 54px "DM Sans", sans-serif';
        g.fillText(`tescilli lezzet · ${st.iller.length} il`, 90, 540);
        g.font = '500 44px "DM Sans", sans-serif';
        st.ids.slice(0, 5).forEach((id, i) => {
          let t = L[id][0];
          while (g.measureText('• ' + t).width > W - 180 && t.length > 4) t = t.slice(0, -2) + '…';
          g.fillText('• ' + t, 90, 700 + i * 76);
        });
        g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '500 34px "DM Sans", sans-serif';
        g.fillText(location.host + '/lezzet-haritasi/harita/pasaport', 90, H - 90);
        return new Promise(r => c.toBlob(r, 'image/png'));
      };
      $('[data-pp-share]', pp).addEventListener('click', async e => {
        const b = e.currentTarget;
        const blob = await kart();
        const file = new File([blob], 'lezzet-pasaportum.png', { type: 'image/png' });
        const text = `${st.ids.length} tescilli lezzet, ${st.iller.length} il. Lezzet pasaportum:`;
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], text, url: location.origin + '/lezzet-haritasi/harita/' }); return; } catch (er) { if (er.name === 'AbortError') return; }
        }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        toast(b, 'Kart indirildi');
      });
    });
  }

  document.querySelectorAll('[data-sk-filtre]').forEach(f => {
    const sec = f.closest('.sk-sec');
    f.addEventListener('click', ev => {
      const b = ev.target.closest('[data-sk-et]'); if (!b) return;
      const on = b.getAttribute('aria-pressed') !== 'true';
      f.querySelectorAll('[data-sk-et]').forEach(x => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', String(on));
      const k = on ? b.dataset.skEt : null;
      sec.classList.toggle('sk-on', !!k);
      sec.querySelectorAll('.sk-list').forEach(ol => {
        let n = 0;
        ol.querySelectorAll('li').forEach(li => { const hit = !!k && (li.dataset.et || '').split(' ').includes(k); li.classList.toggle('sk-hit', hit); n += hit; });
        ol.classList.toggle('sk-bos', !!k && !n);
        const h = ol.previousElementSibling; if (h && h.classList.contains('nk-h')) h.classList.toggle('sk-bos', !!k && !n);
        if (k && n) { const d = ol.closest('details'); if (d) d.open = true; }
      });
    });
  });
})();
