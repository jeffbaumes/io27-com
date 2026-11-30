// The browser side of the site: the theme and sidebar toggles, page-to-page navigation without full reloads
// (the sidebar and a chat in progress stay put), Preact islands inside posts, and the chat about Jeff.

import { Marked } from 'marked';
import { mountIslands, unmountIslands } from './islands/index.jsx';
import alertIcon from 'heroicons/24/outline/exclamation-circle.svg';

const $ = (s, r = document) => r.querySelector(s);
const root = document.documentElement;
const store = {
  get(k, s = localStorage) { try { return s.getItem(k); } catch { return null; } },
  set(k, v, s = localStorage) { try { s.setItem(k, v); } catch { /* private mode */ } },
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- theme ----------

function showTheme() {
  const mode = root.dataset.theme || 'system';
  for (const b of document.querySelectorAll('[data-theme-toggle]')) {
    b.dataset.mode = mode;
    b.title = `Theme: ${mode} (click to change)`;
  }
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-theme-toggle]')) return;
  const next = { system: 'light', light: 'dark', dark: 'system' }[root.dataset.theme || 'system'];
  if (next === 'system') delete root.dataset.theme; else root.dataset.theme = next;
  store.set('theme', next);
  showTheme();
});

// ---------- sidebar ----------

const mobile = () => matchMedia('(max-width: 860px)').matches;
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-sidebar-close]')) { root.classList.remove('sb-mobile-open'); return; }
  if (!e.target.closest('[data-sidebar-toggle]')) return;
  if (mobile()) { root.classList.toggle('sb-mobile-open'); return; }
  const closed = root.classList.toggle('sb-closed');
  store.set('sidebar', closed ? 'closed' : 'open');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') root.classList.remove('sb-mobile-open'); });

for (const d of document.querySelectorAll('.sb-group')) {
  d.addEventListener('toggle', () => {
    const closed = [...document.querySelectorAll('.sb-group')].filter((g) => !g.open).map((g) => g.dataset.group);
    store.set('closedGroups', JSON.stringify(closed));
  });
}

function markCurrent() {
  const path = location.pathname.replace(/\/$/, '') || '/';
  let current = null;
  for (const a of document.querySelectorAll('.sidebar a.sb-item')) {
    const href = a.getAttribute('href');
    const on = href === path;
    if (on) { a.setAttribute('aria-current', 'page'); current = a; } else a.removeAttribute('aria-current');
  }
  if (current) {
    const g = current.closest('details');
    if (g && !g.open) g.open = true;
    const box = $('.sb-scroll'), r = current.getBoundingClientRect(), br = box.getBoundingClientRect();
    if (box.contains(current) && (r.top < br.top || r.bottom > br.bottom)) current.scrollIntoView({ block: 'center' });
  }
}

// ---------- navigation ----------

let lastPage = store.get('chatFrom', sessionStorage) || '/';

function afterPage() {
  const page = $('#page');
  $('#topbar-title').textContent = page.dataset.title;
  if (page.dataset.math && !$('link[data-katex]')) {
    const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/katex/katex.min.css' });
    l.dataset.katex = '';
    document.head.append(l);
  }
  markCurrent();
  mountIslands(page);
  if (page.dataset.kind === 'chat') chat.mount(page);
  else { chat.unmount(); lastPage = location.pathname; store.set('chatFrom', lastPage, sessionStorage); }
  root.classList.remove('sb-mobile-open');
}

async function navigate(href, { push = true } = {}) {
  const url = new URL(href, location.href);
  let doc;
  try {
    const res = await fetch(url.pathname + url.search);
    doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  } catch { location.href = url.href; return; }
  const next = doc.getElementById('page');
  if (!next) { location.href = url.href; return; }
  if (push) history.pushState({}, '', url.href);
  unmountIslands($('#page'));
  $('#page').replaceWith(document.adoptNode(next));
  document.title = doc.title;
  afterPage();
  const target = url.hash && document.getElementById(decodeURIComponent(url.hash.slice(1)));
  if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
}

document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]');
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || /\.[a-z0-9]+$/i.test(url.pathname) || url.pathname.startsWith('/api/')) return;
  if (url.pathname === location.pathname && url.hash) return;
  e.preventDefault();
  if (a.hasAttribute('data-new-chat')) chat.reset();
  if (url.pathname === location.pathname && url.search === location.search) {
    if ($('#page').dataset.kind === 'chat') chat.mount($('#page'));
    root.classList.remove('sb-mobile-open');
    return;
  }
  navigate(url.href);
});
addEventListener('popstate', () => navigate(location.href, { push: false }));

// ---------- chat ----------

const md = new Marked({ gfm: true, breaks: false });
md.use({ renderer: { html: (t) => esc(t.text ?? t.raw ?? '') } }); // the model's raw HTML shows as text

const chat = (() => {
  let state = { messages: [] };
  try { state = JSON.parse(store.get('chat', sessionStorage)) || state; } catch { /* fresh */ }
  let host = null, controller = null, frame = 0;

  const save = () => store.set('chat', JSON.stringify(state), sessionStorage);

  function html(m) {
    if (m.role === 'user') return `<div class="msg user"><div class="bubble">${esc(m.content)}</div></div>`;
    const body = m.content ? md.parse(m.content) : m.error ? '' : '<span class="typing" aria-label="Thinking"><i></i><i></i><i></i></span>';
    const err = m.error ? `<p class="msg-error">${alertIcon.replace('<svg ', '<svg class="icon" width="18" height="18" ')}${esc(m.error)}</p>` : '';
    return `<div class="msg assistant prose">${body}${err}</div>`;
  }

  function render() {
    if (!host) return;
    const nearBottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 160;
    host.classList.toggle('is-empty', !state.messages.length);
    $('#thread', host).innerHTML = state.messages.map(html).join('');
    if (nearBottom) window.scrollTo(0, document.documentElement.scrollHeight);
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); }); };

  async function send(text) {
    if (controller) return;
    state.messages.push({ role: 'user', content: text, page: lastPage });
    const reply = { role: 'assistant', content: '' };
    state.messages.push(reply);
    save();
    if ($('#page').dataset.kind !== 'chat') await navigate('/chat');
    render();
    window.scrollTo(0, document.documentElement.scrollHeight);

    controller = new AbortController();
    composer.busy(true);
    try {
      const history = state.messages.slice(0, -1).filter((m) => m.content && !m.error)
        .map(({ role, content, page }) => ({ role, content, page }));
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: history }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'Something went wrong. Please try again.');
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        reply.content += value;
        schedule();
      }
      if (!reply.content) reply.error = 'No answer came back. Please try again.';
    } catch (e) {
      if (e.name !== 'AbortError') reply.error = e.message || 'Something went wrong. Please try again.';
      else if (!reply.content) reply.error = 'Stopped.';
    } finally {
      controller = null;
      composer.busy(false);
      save();
      render();
    }
  }

  return {
    send,
    stop: () => controller?.abort(),
    busy: () => !!controller,
    mount(el) { host = el; render(); },
    unmount() { host = null; },
    reset() { controller?.abort(); state = { messages: [] }; save(); render(); },
  };
})();

// ---------- composer ----------

const composer = (() => {
  const form = $('#composer'), input = $('#composer-input'), button = $('#composer-send');
  const fit = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 200)}px`; };
  const sync = () => { button.disabled = !chat.busy() && !input.value.trim(); };
  input.addEventListener('input', () => { fit(); sync(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (chat.busy()) { chat.stop(); return; }
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    fit();
    chat.send(text);
  });
  return {
    busy(on) {
      form.classList.toggle('busy', on);
      button.setAttribute('aria-label', on ? 'Stop' : 'Send');
      sync();
    },
  };
})();

showTheme();
afterPage();
