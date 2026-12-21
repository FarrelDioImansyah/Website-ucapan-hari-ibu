import { createClient } from '@supabase/supabase-js';
import { ASSETS, CHARACTERS } from './assets.js';
import './admin.css';

const SESSION_KEY = 'hari_ibu_admin_password';
const AUTO_REFRESH_MS = 5000;
const REQUEST_TIMEOUT_MS = 15000;

const viewport = document.querySelector('#admin-viewport');
const loginView = document.querySelector('#admin-login-view');
const dashboardView = document.querySelector('#admin-dashboard-view');
const logoutButton = document.querySelector('#logout-button');

const loginForm = document.querySelector('#login-form');
const passwordInput = document.querySelector('#admin-password');
const togglePasswordButton = document.querySelector('#toggle-password');
const loginError = document.querySelector('#login-error');
const loginSubmitButton = document.querySelector('#login-submit');

const countPending = document.querySelector('#count-pending');
const countQueued = document.querySelector('#count-queued');
const countRejected = document.querySelector('#count-rejected');
const countAll = document.querySelector('#count-all');

const tabButtons = Array.from(document.querySelectorAll('.tab-btn'));
const searchInput = document.querySelector('#search-input');
const autoRefreshCheckbox = document.querySelector('#auto-refresh-checkbox');
const refreshButton = document.querySelector('#refresh-button');
const adminFeedback = document.querySelector('#admin-feedback');
const messageList = document.querySelector('#message-list');
const emptyState = document.querySelector('#empty-state');

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

const characterMap = new Map(CHARACTERS.map((char) => [char.id, char]));

const state = {
  password: '',
  messages: [],
  filter: 'pending',
  search: '',
  busyIds: new Set(),
  refreshTimer: null,
  isFetching: false,
};

function hydrateAssets() {
  viewport.style.setProperty('--bg-sky', `url("${ASSETS.bgFix}")`);
  document.querySelectorAll('[data-asset]').forEach((img) => {
    const key = img.getAttribute('data-asset');
    if (ASSETS[key]) {
      img.src = ASSETS[key];
    }
  });
}

function setFeedback(text, { isError = false } = {}) {
  adminFeedback.textContent = text;
  adminFeedback.className = isError ? 'admin-feedback is-error' : 'admin-feedback';
}

function isAuthError(error) {
  return error?.code === '42501' || `${error?.message || ''}`.toLowerCase().includes('password');
}

function isMissingRpcError(error) {
  const msg = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return error?.code === 'PGRST202' || msg.includes('admin_list_messages') || msg.includes('admin_moderate_message');
}

function formatDateTime(isoString) {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function getStatusMeta(status) {
  switch (status) {
    case 'pending':
      return { label: 'Menunggu ACC', className: 'badge-pending' };
    case 'queued':
      return { label: 'Di-ACC', className: 'badge-queued' };
    case 'rejected':
      return { label: 'Ditolak', className: 'badge-rejected' };
    case 'displaying':
      return { label: 'Sedang Tampil', className: 'badge-other' };
    case 'completed':
      return { label: 'Selesai Tampil', className: 'badge-other' };
    default:
      return { label: status || 'Unknown', className: 'badge-other' };
  }
}

function updateStats() {
  let pending = 0;
  let queued = 0;
  let rejected = 0;

  for (const msg of state.messages) {
    if (msg.queue_status === 'pending') pending += 1;
    else if (msg.queue_status === 'queued') queued += 1;
    else if (msg.queue_status === 'rejected') rejected += 1;
  }

  countPending.textContent = String(pending);
  countQueued.textContent = String(queued);
  countRejected.textContent = String(rejected);
  countAll.textContent = String(state.messages.length);
}

function getFilteredMessages() {
  const query = state.search.trim().toLowerCase();

  return state.messages.filter((msg) => {
    if (state.filter !== 'all' && msg.queue_status !== state.filter) {
      return false;
    }
    if (!query) return true;
    const namaMatch = (msg.nama || '').toLowerCase().includes(query);
    const pesanMatch = (msg.pesan || '').toLowerCase().includes(query);
    return namaMatch || pesanMatch;
  });
}

function createActionButton(label, className, messageId, decision, isBusy) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `action-btn ${className}`;
  btn.textContent = isBusy ? '...' : label;
  btn.disabled = isBusy;
  btn.addEventListener('click', () => handleModerate(messageId, decision));
  return btn;
}

function renderMessages() {
  updateStats();
  const filtered = getFilteredMessages();
  messageList.textContent = '';

  if (filtered.length === 0) {
    emptyState.hidden = false;
    return;
  }

  emptyState.hidden = true;
  const fragment = document.createDocumentFragment();

  for (const msg of filtered) {
    const card = document.createElement('article');
    card.className = 'msg-card';

    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar';
    const char = characterMap.get(msg.karakter_id);
    if (char) {
      const img = document.createElement('img');
      img.src = char.choiceImg;
      img.alt = char.label;
      avatar.appendChild(img);
    } else {
      const fallback = document.createElement('span');
      fallback.className = 'msg-avatar-fallback';
      fallback.textContent = msg.karakter_id ? `#${msg.karakter_id}` : '-';
      avatar.appendChild(fallback);
    }

    const content = document.createElement('div');
    content.className = 'msg-content';

    const meta = document.createElement('div');
    meta.className = 'msg-meta';

    const nameEl = document.createElement('span');
    nameEl.className = 'msg-name';
    nameEl.textContent = (msg.nama || '').toUpperCase();

    const statusMeta = getStatusMeta(msg.queue_status);
    const badge = document.createElement('span');
    badge.className = `msg-badge ${statusMeta.className}`;
    badge.textContent = statusMeta.label;

    const charTag = document.createElement('span');
    charTag.className = 'msg-char-tag';
    charTag.textContent = char ? `Karakter ${char.id} (${char.label})` : 'Tanpa karakter';

    const timeEl = document.createElement('span');
    timeEl.className = 'msg-time';
    timeEl.textContent = formatDateTime(msg.created_at);

    meta.append(nameEl, badge, charTag, timeEl);

    const textEl = document.createElement('p');
    textEl.className = 'msg-text';
    textEl.textContent = msg.pesan || '';

    content.append(meta, textEl);

    const actions = document.createElement('div');
    actions.className = 'msg-actions';
    const isBusy = state.busyIds.has(msg.id);

    if (msg.queue_status === 'pending') {
      actions.append(
        createActionButton('ACC', 'action-acc', msg.id, 'queued', isBusy),
        createActionButton('Tolak', 'action-reject', msg.id, 'rejected', isBusy),
      );
    } else if (msg.queue_status === 'queued') {
      actions.append(
        createActionButton('Tolak', 'action-reject', msg.id, 'rejected', isBusy),
      );
    } else if (msg.queue_status === 'rejected') {
      actions.append(
        createActionButton('ACC', 'action-acc', msg.id, 'queued', isBusy),
      );
    }

    card.append(avatar, content, actions);
    fragment.appendChild(card);
  }

  messageList.appendChild(fragment);
}

async function fetchMessages(passwordToUse, { silent = false } = {}) {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi di file .env.');
  }
  if (state.isFetching) return null;

  state.isFetching = true;
  if (!silent) {
    refreshButton.disabled = true;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const { data, error } = await supabase
      .rpc('admin_list_messages', { p_password: passwordToUse })
      .abortSignal(controller.signal);

    if (error) throw error;
    state.messages = Array.isArray(data) ? data : [];
    renderMessages();
    return state.messages;
  } finally {
    clearTimeout(timeout);
    state.isFetching = false;
    refreshButton.disabled = false;
  }
}

async function handleModerate(messageId, decision) {
  if (!supabase || !state.password || state.busyIds.has(messageId)) return;

  state.busyIds.add(messageId);
  renderMessages();
  setFeedback('');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const { data, error } = await supabase
      .rpc('admin_moderate_message', {
        p_password: state.password,
        p_id: messageId,
        p_decision: decision,
      })
      .abortSignal(controller.signal);

    if (error) throw error;

    const updated = Array.isArray(data) ? data[0] : data;
    if (updated) {
      state.messages = state.messages.map((item) => (item.id === updated.id ? updated : item));
    } else {
      await fetchMessages(state.password, { silent: true });
    }

    const actionWord = decision === 'queued' ? 'di-ACC dan masuk antrean layar.' : 'ditolak.';
    setFeedback(`Pesan #${messageId} berhasil ${actionWord}`);
  } catch (error) {
    console.error('Gagal memoderasi pesan:', error);
    if (isAuthError(error)) {
      logout('Sesi password tidak valid. Silakan login ulang.');
      return;
    }
    setFeedback('Gagal mengubah status pesan. Periksa koneksi lalu coba lagi.', { isError: true });
  } finally {
    clearTimeout(timeout);
    state.busyIds.delete(messageId);
    renderMessages();
  }
}

function stopAutoRefresh() {
  if (state.refreshTimer) {
    clearInterval(state.refreshTimer);
    state.refreshTimer = null;
  }
}

function startAutoRefresh() {
  stopAutoRefresh();
  if (!autoRefreshCheckbox.checked || !state.password) return;

  state.refreshTimer = setInterval(async () => {
    try {
      await fetchMessages(state.password, { silent: true });
    } catch (error) {
      if (isAuthError(error)) {
        logout('Sesi admin berakhir. Silakan login ulang.');
      }
    }
  }, AUTO_REFRESH_MS);
}

function enterDashboard(password) {
  state.password = password;
  sessionStorage.setItem(SESSION_KEY, password);
  loginError.textContent = '';
  loginView.hidden = true;
  dashboardView.hidden = false;
  logoutButton.hidden = false;
  setFeedback('');
  startAutoRefresh();
}

function logout(message = '') {
  stopAutoRefresh();
  state.password = '';
  state.messages = [];
  state.busyIds.clear();
  sessionStorage.removeItem(SESSION_KEY);
  dashboardView.hidden = true;
  logoutButton.hidden = true;
  loginView.hidden = false;
  loginForm.reset();
  loginError.textContent = message;
  passwordInput.focus();
}

// Event listeners
togglePasswordButton.addEventListener('click', () => {
  const isMasked = passwordInput.type === 'password';
  passwordInput.type = isMasked ? 'text' : 'password';
  togglePasswordButton.textContent = isMasked ? 'Tutup' : 'Lihat';
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const pw = passwordInput.value;
  if (!pw) {
    loginError.textContent = 'Password wajib diisi.';
    passwordInput.focus();
    return;
  }

  loginError.textContent = '';
  loginSubmitButton.disabled = true;
  loginSubmitButton.textContent = 'Memeriksa...';

  try {
    await fetchMessages(pw);
    enterDashboard(pw);
  } catch (error) {
    console.error('Login admin gagal:', error);
    if (isAuthError(error)) {
      loginError.textContent = 'Password salah.';
    } else if (isMissingRpcError(error)) {
      loginError.textContent = 'Fungsi admin di Supabase belum dibuat. Jalankan ulang supabase/schema.sql di SQL Editor Supabase.';
    } else if (error.name === 'AbortError') {
      loginError.textContent = 'Koneksi timeout. Coba lagi.';
    } else {
      loginError.textContent = error.message || 'Gagal terhubung ke Supabase.';
    }
    passwordInput.focus();
  } finally {
    loginSubmitButton.disabled = false;
    loginSubmitButton.textContent = 'Masuk Admin';
  }
});

logoutButton.addEventListener('click', () => logout());

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.filter = btn.dataset.filter || 'pending';
    tabButtons.forEach((other) => {
      const active = other === btn;
      other.classList.toggle('is-active', active);
      other.setAttribute('aria-selected', String(active));
    });
    renderMessages();
  });
});

searchInput.addEventListener('input', () => {
  state.search = searchInput.value;
  renderMessages();
});

autoRefreshCheckbox.addEventListener('change', () => {
  if (autoRefreshCheckbox.checked) {
    startAutoRefresh();
  } else {
    stopAutoRefresh();
  }
});

refreshButton.addEventListener('click', async () => {
  if (!state.password) return;
  setFeedback('');
  try {
    await fetchMessages(state.password);
    setFeedback('Daftar pesan diperbarui.');
  } catch (error) {
    if (isAuthError(error)) {
      logout('Sesi tidak valid. Silakan login ulang.');
      return;
    }
    setFeedback('Gagal memuat ulang daftar pesan.', { isError: true });
  }
});

// Init
hydrateAssets();
const savedPassword = sessionStorage.getItem(SESSION_KEY);
if (savedPassword) {
  fetchMessages(savedPassword)
    .then(() => enterDashboard(savedPassword))
    .catch(() => {
      sessionStorage.removeItem(SESSION_KEY);
      passwordInput.focus();
    });
} else {
  passwordInput.focus();
}
