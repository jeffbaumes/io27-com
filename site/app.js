// The browser side of the site: the theme and sidebar toggles, page-to-page navigation without full reloads
// (the sidebar and a chat in progress stay put), Preact islands inside posts, and the chat about Jeff.

import { Marked } from 'marked';
import { mountIslands, unmountIslands } from './islands/index.jsx';
import alertIcon from 'heroicons/24/outline/exclamation-circle.svg';
import trashIcon from 'heroicons/24/outline/trash.svg';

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
    const state = {};
    for (const g of document.querySelectorAll('.sb-group')) state[g.dataset.group] = g.open;
    store.set('sbGroups', JSON.stringify(state));
  });
}

// The sidebar link for this page: its path, or for a chat, /chat?c=<id> (a new chat is just /chat).
function currentHref() {
  const path = location.pathname.replace(/\/$/, '') || '/';
  if (path !== '/chat') return path;
  const id = new URLSearchParams(location.search).get('c');
  return id ? `/chat?c=${encodeURIComponent(id)}` : '/chat';
}

function markCurrent() {
  const here = currentHref();
  let current = null;
  for (const a of document.querySelectorAll('.sidebar a.sb-item')) {
    if (a.getAttribute('href') === here) { a.setAttribute('aria-current', 'page'); current = a; } else a.removeAttribute('aria-current');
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
  mountIslands(page);
  if (page.dataset.kind === 'chat') chat.mount(page);
  else { chat.unmount(); lastPage = location.pathname; store.set('chatFrom', lastPage, sessionStorage); }
  markCurrent();
  root.classList.remove('sb-mobile-open');
}

async function navigate(href, { push = true, replace = false } = {}) {
  const url = new URL(href, location.href);
  let doc;
  try {
    const res = await fetch(url.pathname + url.search);
    doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  } catch { location.href = url.href; return; }
  const next = doc.getElementById('page');
  if (!next) { location.href = url.href; return; }
  if (replace) history.replaceState({}, '', url.href);
  else if (push) history.pushState({}, '', url.href);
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
  if (url.pathname === location.pathname && url.search === location.search) {
    if ($('#page').dataset.kind === 'chat') chat.mount($('#page'));
    root.classList.remove('sb-mobile-open');
    return;
  }
  navigate(url.href);
});
addEventListener('popstate', () => navigate(location.href, { push: false }));

// ---------- chats ----------
// Every conversation is kept only in this browser (localStorage 'chats', newest first); nothing is stored on
// the server. A chat's page is /chat?c=<id>, and /chat is a new, empty one. A question asked on a chat's page
// continues that chat; one asked anywhere else starts a new chat.

const md = new Marked({ gfm: true, breaks: false });
md.use({ renderer: { html: (t) => esc(t.text ?? t.raw ?? '') } }); // the model's raw HTML shows as text

const MAX_CHATS = 100;

function titleFrom(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= 48) return t;
  const cut = t.slice(0, 48);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 24 ? cut.lastIndexOf(' ') : 48).replace(/[\s,.;:!?-]+$/, '')}…`;
}

const chat = (() => {
  let list = [];
  try { list = JSON.parse(store.get('chats')) || []; } catch { /* none yet */ }
  let currentId = null; // the chat on screen, when the chat page is showing
  let host = null, controller = null, streamingId = null, frame = 0;

  const find = (id) => list.find((c) => c.id === id) || null;
  const current = () => find(currentId);

  function save() {
    list.sort((a, b) => b.updated - a.updated);
    list = list.slice(0, MAX_CHATS);
    store.set('chats', JSON.stringify(list));
    window.renderChatList?.();
    markCurrent();
  }

  function html(m) {
    if (m.role === 'user') return `<div class="msg user"><div class="bubble">${esc(m.content)}</div></div>`;
    const body = m.content ? md.parse(m.content) : m.error ? '' : '<span class="typing" aria-label="Thinking"><i></i><i></i><i></i></span>';
    const err = m.error ? `<p class="msg-error">${alertIcon.replace('<svg ', '<svg class="icon" width="18" height="18" ')}${esc(m.error)}</p>` : '';
    return `<div class="msg assistant prose">${body}${err}</div>`;
  }

  function render() {
    if (!host) return;
    const c = current(), messages = c ? c.messages : [];
    const nearBottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 160;
    host.classList.toggle('is-empty', !messages.length);
    $('#thread', host).innerHTML = messages.map(html).join('');
    const title = c ? c.title : 'New chat';
    $('#topbar-title').textContent = title;
    document.title = `${title} · Jeff Baumes`;
    if (nearBottom) window.scrollTo(0, document.documentElement.scrollHeight);
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); }); };

  async function send(text) {
    if (controller) return;
    let c = $('#page').dataset.kind === 'chat' ? current() : null;
    if (!c) {
      c = { id: Math.random().toString(36).slice(2, 10), title: titleFrom(text), created: Date.now(), updated: Date.now(), messages: [] };
      list.unshift(c);
      currentId = c.id;
    }
    c.messages.push({ role: 'user', content: text, page: lastPage });
    const reply = { role: 'assistant', content: '' };
    c.messages.push(reply);
    c.updated = Date.now();
    save();
    const href = `/chat?c=${encodeURIComponent(c.id)}`;
    if ($('#page').dataset.kind !== 'chat') await navigate(href);
    else if (currentHref() !== href) history.replaceState({}, '', href);
    markCurrent();
    render();
    window.scrollTo(0, document.documentElement.scrollHeight);

    controller = new AbortController();
    streamingId = c.id;
    composer.busy(true);
    try {
      const history = c.messages.slice(0, -1).filter((m) => m.content && !m.error)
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
        if (currentId === c.id) schedule();
      }
      if (!reply.content) reply.error = 'No answer came back. Please try again.';
    } catch (e) {
      if (e.name !== 'AbortError') reply.error = e.message || 'Something went wrong. Please try again.';
      else if (!reply.content) reply.error = 'Stopped.';
    } finally {
      controller = null;
      streamingId = null;
      composer.busy(false);
      if (find(c.id)) { c.updated = Date.now(); save(); }
      render();
    }
  }

  function remove(id) {
    if (streamingId === id) controller?.abort();
    list = list.filter((c) => c.id !== id);
    const wasOpen = currentId === id;
    if (wasOpen) currentId = null;
    save();
    if (wasOpen && $('#page').dataset.kind === 'chat') { history.replaceState({}, '', '/chat'); render(); markCurrent(); }
  }

  return {
    send,
    remove,
    stop: () => controller?.abort(),
    busy: () => !!controller,
    // The chat page shows the chat named in the URL, or a new one.
    mount(el) {
      host = el;
      const id = new URLSearchParams(location.search).get('c');
      currentId = id && find(id) ? id : null;
      if (id && !currentId) history.replaceState({}, '', '/chat');
      render();
    },
    unmount() { host = null; currentId = null; },
  };
})();

// The ⋯ button on a chat in the sidebar opens a small menu; for now it only deletes.
const chatMenu = (() => {
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  menu.innerHTML = `<button type="button" role="menuitem" data-delete>${trashIcon.replace('<svg ', '<svg class="icon" width="16" height="16" ')}Delete</button>`;
  document.body.append(menu);
  let forId = null, opener = null;

  function close() {
    menu.hidden = true;
    opener?.setAttribute('aria-expanded', 'false');
    opener?.closest('.sb-chat')?.classList.remove('menu-open');
    forId = opener = null;
  }
  function open(button) {
    close();
    forId = button.dataset.chatMenu;
    opener = button;
    button.setAttribute('aria-expanded', 'true');
    button.closest('.sb-chat').classList.add('menu-open');
    const r = button.getBoundingClientRect();
    menu.hidden = false;
    menu.style.left = `${Math.min(r.left, innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${r.bottom + menu.offsetHeight + 4 > innerHeight ? r.top - menu.offsetHeight - 4 : r.bottom + 4}px`;
    menu.querySelector('button').focus();
  }

  document.addEventListener('click', (e) => {
    const button = e.target.closest('[data-chat-menu]');
    if (button) { e.preventDefault(); if (opener === button) close(); else open(button); return; }
    if (e.target.closest('[data-delete]') && forId) { const id = forId; close(); chat.remove(id); return; }
    if (!e.target.closest('.menu')) close();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { const o = opener; close(); o?.focus(); } });
  $('.sb-scroll').addEventListener('scroll', close, { passive: true });
  addEventListener('resize', close);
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
