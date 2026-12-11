// CleverTools shell: icons, thumbnail drawings, tool data, masthead, Display panel.
// Shared by specimen.html and screens.html.
(() => {
  const root = document.documentElement;
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };

  // Apply saved display settings before first paint
  const savedText = store.get('ch-text');
  if (savedText && savedText !== 'normal') root.dataset.text = savedText;
  const savedTheme = store.get('ch-theme');
  if (savedTheme) root.dataset.theme = savedTheme;

  // ── Icons (24px, 2px stroke) + thumbnail drawings (160×90) ──
  const SPRITE = `
<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">
<symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></symbol>
<symbol id="i-text" viewBox="0 0 24 24"><path d="M3 19 8.5 5h1L15 19M5 14h8M16 19l3-7.5h.5L22 19M17 16.5h4.5"/></symbol>
<symbol id="i-home" viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></symbol>
<symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></symbol>
<symbol id="i-grid" viewBox="0 0 24 24"><rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/></symbol>
<symbol id="i-help" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.5v.01"/></symbol>
<symbol id="i-file" viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></symbol>
<symbol id="i-image" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></symbol>
<symbol id="i-pen" viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></symbol>
<symbol id="i-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></symbol>
<symbol id="i-check" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></symbol>
<symbol id="i-copy" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></symbol>
<symbol id="i-x" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></symbol>
<symbol id="i-alert" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></symbol>
<symbol id="i-info" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.01"/></symbol>
<symbol id="i-down" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></symbol>
<symbol id="i-save" viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></symbol>
<symbol id="i-send" viewBox="0 0 24 24"><path d="M12 15V4M7 8.5 12 4l5 4.5M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6"/></symbol>
<symbol id="i-again" viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/></symbol>
<symbol id="i-print" viewBox="0 0 24 24"><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/></symbol>
<symbol id="i-lock" viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></symbol>
<symbol id="i-go" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></symbol>
<symbol id="i-left" viewBox="0 0 24 24"><path d="M19 12H5M11 18l-6-6 6-6"/></symbol>
<symbol id="i-logo" viewBox="0 0 24 24"><path d="M5 12.5 10 17.5 19.5 7"/></symbol>

<symbol id="t-shrink" viewBox="0 0 160 90"><rect x="24" y="10" width="50" height="70" rx="5"/><path fill="none" d="M35 27h28M35 38h28M35 49h18"/><path fill="none" d="M84 45h20m-8-8 8 8-8 8"/><rect x="114" y="31" width="24" height="32" rx="4"/></symbol>
<symbol id="t-join" viewBox="0 0 160 90"><rect x="14" y="12" width="36" height="48" rx="4"/><rect x="36" y="30" width="36" height="48" rx="4"/><path fill="none" d="M84 45h20m-8-8 8 8-8 8"/><rect x="122" y="20" width="30" height="58" rx="4"/><rect x="115" y="12" width="30" height="58" rx="4"/></symbol>
<symbol id="t-split" viewBox="0 0 160 90"><rect x="30" y="20" width="40" height="58" rx="4"/><rect x="22" y="14" width="40" height="58" rx="4"/><rect x="14" y="8" width="40" height="58" rx="4"/><path fill="none" d="M84 45h20m-8-8 8 8-8 8"/><rect x="116" y="16" width="36" height="58" rx="4"/><path fill="none" d="M124 32h20M124 42h20M124 52h12"/></symbol>
<symbol id="t-sign" viewBox="0 0 160 90"><rect x="48" y="6" width="64" height="78" rx="5"/><path fill="none" d="M58 20h44M58 30h44M58 40h28"/><path fill="none" d="M58 66c5-12 9-14 11-6s5 9 9-1 7-8 9 0 6 6 14-2"/><path fill="none" stroke-dasharray="3 5" d="M58 74h44"/></symbol>
<symbol id="t-rotate" viewBox="0 0 160 90"><rect x="10" y="22" width="64" height="46" rx="5"/><path fill="none" d="M22 32v26M32 32v26M42 32v16"/><path fill="none" d="M84 34c10-10 22-8 26 2m0-10v10h-10"/><rect x="116" y="10" width="36" height="70" rx="5"/><path fill="none" d="M124 25h20M124 35h20M124 45h12"/></symbol>
<symbol id="t-heic" viewBox="0 0 160 90"><rect x="22" y="6" width="44" height="78" rx="9"/><path fill="none" d="M38 13h12"/><rect x="29" y="22" width="30" height="40" rx="3"/><path fill="none" d="m31 58 9-10 7 7 3-3 7 6"/><path fill="none" d="M80 45h20m-8-8 8 8-8 8"/><rect x="108" y="20" width="44" height="50" rx="4"/><circle cx="140" cy="33" r="5" fill="none"/><path fill="none" d="m112 64 13-15 10 10 5-4 10 9"/></symbol>
<symbol id="t-photos" viewBox="0 0 160 90"><rect x="12" y="14" width="44" height="34" rx="4"/><path fill="none" d="m16 44 13-13 10 9 6-5 9 9"/><rect x="26" y="38" width="44" height="34" rx="4"/><path fill="none" d="m30 68 13-13 10 9 6-5 9 9"/><path fill="none" d="M82 45h20m-8-8 8 8-8 8"/><rect x="114" y="10" width="38" height="70" rx="4"/><path fill="none" d="m119 50 9-9 7 6 4-3 7 7"/></symbol>
<symbol id="t-photo-small" viewBox="0 0 160 90"><rect x="12" y="10" width="66" height="70" rx="5"/><circle cx="60" cy="30" r="7" fill="none"/><path fill="none" d="m16 74 22-24 15 15 9-7 15 14"/><path fill="none" d="M88 45h18m-7-7 7 7-7 7"/><rect x="116" y="31" width="30" height="30" rx="4"/><path fill="none" d="m118 58 9-10 6 6 3-3 8 7"/></symbol>
<symbol id="t-count" viewBox="0 0 160 90"><rect x="14" y="10" width="52" height="70" rx="5"/><path fill="none" d="M24 26h32M24 37h32M24 48h32M24 59h20"/><path fill="none" d="M76 45h20m-8-8 8 8-8 8"/><text x="128" y="58" fill="currentColor" stroke="none" font-family="Atkinson Hyperlegible Next, sans-serif" font-size="40" font-weight="800" text-anchor="middle">123</text></symbol>
<symbol id="t-caps" viewBox="0 0 160 90"><text x="42" y="60" fill="currentColor" stroke="none" font-family="Atkinson Hyperlegible Next, sans-serif" font-size="42" font-weight="800" text-anchor="middle">AB</text><path fill="none" d="M74 45h20m-8-8 8 8-8 8"/><text x="124" y="60" fill="currentColor" stroke="none" font-family="Atkinson Hyperlegible Next, sans-serif" font-size="42" font-weight="800" text-anchor="middle">Ab</text></symbol>
<symbol id="t-qr" viewBox="0 0 160 90"><g fill="currentColor" stroke="none"><path d="M45 8h24v24H45zm5 5v14h14V13zM91 8h24v24H91zm5 5v14h14V13zM45 54h24v24H45zm5 5v14h14V59z"/><path d="M55 18h4v4h-4zM101 18h4v4h-4zM55 64h4v4h-4zM75 8h6v6h-6zM75 20h6v6h-6zM75 38h6v6h-6zM45 38h6v6h-6zM57 38h6v6h-6zM87 38h6v6h-6zM99 38h6v6h-6zM109 44h6v6h-6zM75 50h6v6h-6zM87 54h6v6h-6zM99 60h6v6h-6zM109 72h6v6h-6zM75 66h6v6h-6zM87 72h6v6h-6zM93 44h6v6h-6z"/></g></symbol>
</svg>`;
  document.body.insertAdjacentHTML('afterbegin', SPRITE);

  // ── Data ──
  const CATS = {
    pdf:   { name: 'PDFs',     icon: 'i-file',  color: 'var(--cat-pdf)' },
    photo: { name: 'Photos',   icon: 'i-image', color: 'var(--cat-photo)' },
    text:  { name: 'Writing',  icon: 'i-pen',   color: 'var(--cat-text)' },
    day:   { name: 'Everyday', icon: 'i-sun',   color: 'var(--cat-day)' },
  };
  // Catalog: each entry is a doorway to one or more real jobs in app/engine.js
  const TOOLS = [
    { id: 'pdf-small',   cat: 'pdf',   jobs: ['pdf-small'],                name: 'Make a PDF smaller',                 help: 'So it fits in an email',               time: '5 sec',   draw: 't-shrink',      accept: 'application/pdf,.pdf', words: 'compress reduce shrink size email big large' },
    { id: 'heic',        cat: 'photo', jobs: ['heic-jpg'],                 name: 'Open iPhone photos on any computer', help: 'Turns HEIC photos into normal JPG',    time: '5 sec',   draw: 't-heic',        accept: '.heic,.heif,image/heic,image/heif', words: 'heic heif jpg jpeg convert iphone apple open', isNew: true },
    { id: 'photos-pdf',  cat: 'photo', jobs: ['img-pdf'],                  name: 'Turn photos into a PDF',             help: 'One page for each photo',              time: '10 sec',  draw: 't-photos',      accept: 'image/*,.heic,.heif', words: 'picture image jpg png scan convert document' },
    { id: 'join',        cat: 'pdf',   jobs: ['pdf-join', 'img-pdf'],      name: 'Join PDFs into one',                 help: 'Put several files together',           time: '5 sec',   draw: 't-join',        accept: 'application/pdf,.pdf,image/*,.heic', words: 'merge combine together' },
    { id: 'photo-small', cat: 'photo', jobs: ['img-small'],                name: 'Make a photo smaller',               help: 'Faster to send and share',             time: '2 sec',   draw: 't-photo-small', accept: 'image/*,.heic,.heif', words: 'picture image compress resize shrink email' },
    { id: 'split',       cat: 'pdf',   jobs: ['pdf-pages'],                name: 'Take pages out of a PDF',            help: 'Keep only the pages you want',         time: '5 sec',   draw: 't-split',       accept: 'application/pdf,.pdf', words: 'split extract remove delete pages keep' },
    { id: 'rotate',      cat: 'pdf',   jobs: ['pdf-rotate', 'img-rotate'], name: 'Turn a sideways page',               help: 'For PDFs and photos',                  time: '2 sec',   draw: 't-rotate',      accept: 'application/pdf,.pdf,image/*,.heic', words: 'rotate sideways upside down photo' },
    { id: 'pdf-photos',  cat: 'pdf',   jobs: ['pdf-photos'],               name: 'Turn PDF pages into photos',         help: 'Easy to send on WhatsApp',             time: '5 sec',   draw: 't-photos',      accept: 'application/pdf,.pdf', words: 'pdf to jpg image picture whatsapp convert' },
    { id: 'count',       cat: 'text',  jobs: ['text-count'],               name: 'Count words',                        help: 'Paste your text to see the count',     time: 'Instant', draw: 't-count',       accept: '.txt,text/plain', text: true, words: 'word count letters characters' },
    { id: 'caps',        cat: 'text',  jobs: ['text-caps'],                name: 'Fix text typed in CAPITALS',         help: 'Turns SHOUTING into normal text',      time: 'Instant', draw: 't-caps',        accept: '.txt,text/plain', text: true, words: 'caps lock uppercase lowercase case shouting', isNew: true },
  ];
  // Recently used: real, kept in this browser only
  const RECENT = (() => { try { return JSON.parse(localStorage.getItem('ch-recent') || '{}'); } catch { return {}; } })();
  const markUsed = id => { RECENT[id] = Date.now(); try { localStorage.setItem('ch-recent', JSON.stringify(RECENT)); } catch {} };
  const when = t => { const d = Math.floor((Date.now() - t) / 864e5); return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 7 ? `${d} days ago` : d < 14 ? 'last week' : 'a while ago'; };
  const byId = id => TOOLS.find(t => t.id === id);

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const thumb = (t, { badge = true } = {}) =>
    `<div class="thumb" data-thumb="${t.id}"><svg viewBox="0 0 160 90" aria-hidden="true"><use href="#${t.draw}"/></svg>${badge ? `<span class="thumb__time">${t.time}</span>` : ''}${t.isNew && badge ? '<span class="thumb__new">New</span>' : ''}</div>`;
  const card = (t, { row = false, recent = false } = {}) => {
    const c = CATS[t.cat];
    const meta = recent && RECENT[t.id] ? `You used this ${when(RECENT[t.id])}` : `${c.name} · ${t.help}`;
    return `<a class="card press${row ? ' card--row' : ''}" href="/app/#tool=${t.id}" data-tool="${t.id}" style="--c:${c.color}">
      ${thumb(t)}
      <span class="card__body"><span class="card__dot" aria-hidden="true"><svg class="icon"><use href="#${c.icon}"/></svg></span>
      <span><span class="card__title">${esc(t.name)}</span><span class="card__meta">${esc(meta)}</span></span></span></a>`;
  };

  // ── Masthead + Display panel ──
  function mast() {
    const home = document.body?.dataset.page ? '/' : '/app/'; // pages built by seo/build.mjs live at clean addresses
    return `<header class="mast"><div class="mast__in">
      <a class="logo" href="${home}" data-home><img class="logo__mark" src="/design/brand/app-icon.png" alt="" width="44" height="44"><span class="logo__word">CleverTools</span></a>
      <form class="search" role="search" action="${home}" data-search-form>
        <label class="vh" for="q">Search tools</label>
        <input id="q" name="q" type="search" placeholder="Find a tool" autocomplete="off" enterkeyhint="search">
        <button type="submit"><svg class="icon"><use href="#i-search"/></svg>Search</button>
      </form>
      <details class="display">
        <summary class="btn btn--tonal btn--sm press"><svg class="icon"><use href="#i-text"/></svg>Text size</summary>
        <div class="display__panel"><div class="display__in">
          <fieldset class="seg" data-pref="text"><legend>Text size</legend><div class="seg__group">
            <label><input type="radio" name="pref-text" value="normal">Normal</label>
            <label><input type="radio" name="pref-text" value="large">Large</label>
            <label><input type="radio" name="pref-text" value="larger">Larger</label>
          </div></fieldset>
          <fieldset class="seg" data-pref="theme"><legend>Screen</legend><div class="seg__group">
            <label><input type="radio" name="pref-theme" value="light">Light</label>
            <label><input type="radio" name="pref-theme" value="dark">Dark</label>
            <label><input type="radio" name="pref-theme" value="auto">Auto</label>
          </div></fieldset>
          <button class="btn btn--secondary btn--sm press" type="button" data-close-display><svg class="icon"><use href="#i-check"/></svg>Done</button>
        </div></div>
      </details>
    </div></header>`;
  }

  function mountMast(el) {
    el.outerHTML = mast();
    const d = document.querySelector('.display');
    d.querySelector(`input[name=pref-text][value=${root.dataset.text || 'normal'}]`).checked = true;
    d.querySelector(`input[name=pref-theme][value=${root.dataset.theme || 'auto'}]`).checked = true; // Auto: follow the computer
    const instant = fn => { root.classList.add('is-switching'); fn(); requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('is-switching'))); };
    d.addEventListener('change', e => instant(() => {
      if (e.target.name === 'pref-text') {
        e.target.value === 'normal' ? delete root.dataset.text : root.dataset.text = e.target.value;
        store.set('ch-text', e.target.value);
      } else {
        if (e.target.value === 'auto') { delete root.dataset.theme; try { localStorage.removeItem('ch-theme'); } catch {} }
        else { root.dataset.theme = e.target.value; store.set('ch-theme', e.target.value); }
      }
      document.dispatchEvent(new CustomEvent('ch:display'));
    }));
    d.querySelector('[data-close-display]').addEventListener('click', () => { d.open = false; d.querySelector('summary').focus(); });
    // Settings at the bottom of the sidebar (wide screens): the same Display panel, moved there here (before the first paint,
    // so it never shows up late; store.css hides it in the masthead on wide screens until then)
    const disp = d, home = d.parentElement;
    if (document.querySelector('.guide')) { // app pages only (not the specimen sheets)
      document.body.insertAdjacentHTML('beforeend', '<div class="sfoot" data-sfoot></div>');
      const sum = disp.querySelector('summary'), plain = sum.innerHTML;
      const gear = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`;
      const wide = matchMedia('(min-width: 1100px)');
      // (under 1100 px it is a round gear at the top right; the word stays for screen readers)
      const place = () => { if (wide.matches) { document.querySelector('[data-sfoot]').append(disp); sum.innerHTML = `${gear}Settings`; } else { home.append(disp); sum.innerHTML = `${gear}<span class="display__word">Settings</span>`; } };
      place(); wide.addEventListener('change', place);
      phoneChrome(disp, wide);
    }
  }

  // ── Phone and tablet (under 1100 px): an app-store frame, drawn by store.css "Phone and tablet" ──
  // A compact frosted bar whose centred title fades in once the page's big title has scrolled under it (IntersectionObserver),
  // the bottom tab bar (Discover · All tools · Recent · Search; kinds are the pills on All tools), and bottom sheets for Settings and Kinds
  // (grabber, tap outside or swipe down to close). Nothing here runs on wide screens' layout: the classes only matter under 1100 px.
  function phoneChrome(disp, wide) {
    const mastIn = document.querySelector('.mast__in'), guide = document.querySelector('.guide'), tabbar = document.querySelector('.tabbar');
    const q = () => document.getElementById('q'), homeView = () => document.getElementById('view-home');
    if (!mastIn || !guide) return;
    mastIn.insertAdjacentHTML('beforeend', '<span class="mast__title" aria-hidden="true"></span>');
    const title = mastIn.querySelector('.mast__title');
    // Help lives in the Settings sheet on narrow screens (the tab bar has no room for it)
    const helpHref = guide.querySelector('[data-nav="help"]')?.getAttribute('href') || '#help';
    disp.querySelector('[data-close-display]')?.insertAdjacentHTML('beforebegin', `<a class="btn btn--secondary btn--sm press display__help" href="${helpHref}" data-nav="help"><svg class="icon"><use href="#i-help"/></svg>Help and questions</a>`);

    // The big title → the compact bar title
    const seen = new Map();
    let io;
    const active = () => [...document.querySelectorAll('#main h1')].find(h => h.offsetParent);
    const update = () => {
      const h = active(), e = h && seen.get(h);
      const past = !!e && e.intersectionRatio < 0.5 && e.boundingClientRect.top < 0; // more than half of it gone off the top
      const t = h ? [...h.childNodes].filter(n => !n.classList?.contains('hero-sub') && !n.classList?.contains('ht-long')).map(n => n.textContent).join('').trim() : ''; // the title only, not its small line
      if (title.textContent !== t) title.textContent = t;
      root.classList.toggle('ch-collapsed', past);
    };
    const watch = () => {
      io ||= new IntersectionObserver(es => { for (const e of es) seen.set(e.target, e); update(); }, { threshold: [0, 0.5, 1] });
      for (const h of document.querySelectorAll('#main h1')) if (!seen.has(h)) { seen.set(h, null); io.observe(h); }
    };
    watch();
    new MutationObserver(() => { watch(); update(); }).observe(document.getElementById('main') || document.body, { childList: true, subtree: true });

    // Tabs: Kinds is "on" on a kind's page, Search while searching
    const kindsBtn = tabbar?.querySelector('[data-tab="kinds"]'), searchBtn = tabbar?.querySelector('[data-tab="search"]');
    const syncTabs = () => {
      if (!tabbar) return;
      const searching = root.classList.contains('ch-search');
      const onKind = !searching && homeView() && !homeView().hidden && !tabbar.querySelector('a[aria-current]') && !!guide.querySelector('[data-guide-cats] [aria-current], [data-guide-cats] [aria-pressed="true"]');
      kindsBtn?.toggleAttribute('data-on', onKind || root.classList.contains('ch-kinds'));
      tabbar.querySelector('[data-nav="all"]')?.toggleAttribute('data-on', onKind); // no Kinds tab: a kind's page lives under All tools
      searchBtn?.toggleAttribute('data-on', searching);
    };
    const setSearch = on => {
      root.classList.toggle('ch-search', on);
      if (!on && q()?.value) { q().value = ''; q().dispatchEvent(new Event('input', { bubbles: true })); }
      syncTabs();
    };
    searchBtn?.addEventListener('click', () => {
      kinds(false); disp.open = false;
      // search on All tools, where the results show as you type (unless a search is already showing)
      if (homeView()?.hidden || (!q()?.value.trim() && !tabbar.querySelector('a[data-nav="all"][aria-current]'))) tabbar.querySelector('a[data-nav="all"]')?.click();
      setSearch(true);
      scrollTo({ top: 0, behavior: 'instant' });
      q()?.focus({ preventScroll: true });
    });
    // Leaving search: any other place you go to from the bars
    document.addEventListener('click', e => { if (e.target.closest('.tabbar a, .guide a, .guide button, .logo, .display__help')) setSearch(false); }, true);
    const afterRoute = () => requestAnimationFrame(() => {
      if (!homeView() || homeView().hidden) root.classList.remove('ch-search');
      else if (q()?.value.trim()) root.classList.add('ch-search');
      syncTabs(); watch(); update();
    });
    for (const t of ['hashchange', 'popstate', 'ch:route', 'load']) addEventListener(t, afterRoute);
    new MutationObserver(syncTabs).observe(document.querySelector('.app') || document.body, { attributes: true, subtree: true, attributeFilter: ['aria-current', 'aria-pressed', 'hidden'] });

    // Sheets: Kinds (the sidebar's list of kinds) and Settings (the Display panel), over one scrim
    document.body.insertAdjacentHTML('beforeend', '<div class="ch-scrim" aria-hidden="true"></div>');
    const scrim = document.body.lastElementChild;
    function kinds(on) {
      if (root.classList.contains('ch-kinds') === on) return;
      root.classList.toggle('ch-kinds', on); kindsBtn?.setAttribute('aria-expanded', String(on)); syncTabs();
      if (on) guide.querySelector('[data-guide-cats] [aria-current], [data-guide-cats] [aria-pressed="true"], [data-guide-cats] a, [data-guide-cats] button')?.focus({ preventScroll: true });
    }
    kindsBtn?.addEventListener('click', () => { disp.open = false; kinds(!root.classList.contains('ch-kinds')); });
    guide.addEventListener('click', e => { if (e.target.closest('a, button')) kinds(false); });
    scrim.addEventListener('click', () => { kinds(false); disp.open = false; });
    disp.addEventListener('toggle', () => { root.classList.toggle('ch-settings', disp.open && !wide.matches); if (disp.open) kinds(false); });
    disp.querySelector('.display__help')?.addEventListener('click', () => { disp.open = false; });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && root.classList.contains('ch-kinds')) { kinds(false); kindsBtn?.focus(); } });
    wide.addEventListener('change', () => { kinds(false); root.classList.remove('ch-settings'); });

    // Swipe a sheet down to close it (phones and tablets; the question box only where it is a sheet, under 720 px)
    let drag = null;
    const closeSheet = s => { if (s === guide) kinds(false); else if (s.matches('dialog')) s.dispatchEvent(new Event('cancel', { cancelable: true })); else disp.open = false; };
    const grab = s => {
      s.addEventListener('touchstart', e => {
        if (wide.matches || e.touches.length > 1 || (s.matches('dialog') && !matchMedia('(max-width: 719px)').matches)) return;
        if (s === guide && !root.classList.contains('ch-kinds')) return;
        if (s.scrollTop > 0) return; // scrolling the sheet's own list first
        drag = { s, y: e.touches[0].clientY, dy: 0, t: performance.now() };
      }, { passive: true });
      s.addEventListener('touchmove', e => {
        if (!drag || drag.s !== s) return;
        const dy = e.touches[0].clientY - drag.y;
        if (dy <= 0) { if (drag.dy) { s.style.transform = ''; drag.dy = 0; } return; }
        if (e.cancelable) e.preventDefault();
        drag.dy = dy; s.style.transition = 'none'; s.style.transform = `translateY(${dy}px)`;
      }, { passive: false });
      s.addEventListener('touchend', () => {
        if (!drag || drag.s !== s) return;
        const { dy, t } = drag; drag = null;
        s.style.transition = ''; s.style.transform = '';
        if (dy > 90 || (dy > 30 && dy / (performance.now() - t) > 0.5)) closeSheet(s);
      });
      s.addEventListener('touchcancel', () => { if (drag?.s === s) { drag = null; s.style.transition = ''; s.style.transform = ''; } });
    };
    grab(guide); grab(disp.querySelector('.display__panel'));
    new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.matches?.('dialog.ask')) grab(n); }).observe(document.body, { childList: true });
  }
  document.querySelectorAll('[data-mast]').forEach(mountMast);

  window.CH = { CATS, TOOLS, RECENT, markUsed, byId, card, thumb, esc, store };
})();
