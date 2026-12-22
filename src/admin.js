import { createClient } from '@supabase/supabase-js';
import { ASSETS, CHARACTERS } from './assets.js';
import { evaluateMessageModeration } from './moderation.js';
import './admin.css';

const SESSION_KEY = 'hari_ibu_admin_password';
const AUTO_REFRESH_MS = 5000;
const REQUEST_TIMEOUT_MS = 15000;

const DEFAULT_PROJECTION_SETTINGS = {
  batch_duration_seconds: 30,
  spawn_interval_seconds: 2,
  text_stroke_px: 1.5,
  font_scale: 1.0,
};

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
const charFilterButtons = Array.from(document.querySelectorAll('.char-filter-btn'));
const charCountEls = {
  all: document.querySelector('#char-count-all'),
  1: document.querySelector('#char-count-1'),
  2: document.querySelector('#char-count-2'),
  3: document.querySelector('#char-count-3'),
  4: document.querySelector('#char-count-4'),
};
const searchInput = document.querySelector('#search-input');
const autoRefreshCheckbox = document.querySelector('#auto-refresh-checkbox');
const refreshButton = document.querySelector('#refresh-button');
const adminFeedback = document.querySelector('#admin-feedback');
const messageList = document.querySelector('#message-list');
const emptyState = document.querySelector('#empty-state');

const settingsSummaryValues = document.querySelector('#settings-summary-values');
const settingsForm = document.querySelector('#projection-settings-form');
const settingsUpdatedAt = document.querySelector('#settings-updated-at');
const settingsFeedback = document.querySelector('#settings-feedback');
const settingsResetButton = document.querySelector('#settings-reset-button');
const settingsSaveButton = document.querySelector('#settings-save-button');

const SETTING_FIELDS = [
  {
    key: 'batch_duration_seconds',
    label: 'Durasi tampil',
    min: 1,
    max: 600,
    input: document.querySelector('#setting-batch-duration'),
    range: document.querySelector('#setting-batch-duration-range'),
  },
  {
    key: 'spawn_interval_seconds',
    label: 'Jeda pergantian',
    min: 0,
    max: 30,
    input: document.querySelector('#setting-spawn-interval'),
    range: document.querySelector('#setting-spawn-interval-range'),
  },
  {
    key: 'text_stroke_px',
    label: 'Ketebalan stroke',
    min: 0,
    max: 9,
    input: document.querySelector('#setting-text-stroke'),
    range: document.querySelector('#setting-text-stroke-range'),
  },
  {
    key: 'font_scale',
    label: 'Skala font',
    min: 0.5,
    max: 2.0,
    input: document.querySelector('#setting-font-scale'),
    range: document.querySelector('#setting-font-scale-range'),
  },
];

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
  characterFilter: 'all',
  search: '',
  busyIds: new Set(),
  refreshTimer: null,
  isFetching: false,
  isSavingSettings: false,
};

function hydrateAssets() {
  viewport.style.setProperty('--bg-sky', `url("${ASSETS.bgFix}")`);
  document.querySelectorAll('[data-asset]').forEach((img) => {
    const key = img.getAttribute('data-asset');
    if (ASSETS[key]) {
      img.src = ASSETS[key];
    }
  });
  document.querySelectorAll('[data-char-thumb]').forEach((img) => {
    const charId = Number(img.getAttribute('data-char-thumb'));
    const char = characterMap.get(charId);
    if (char) {
      img.src = char.choiceImg;
    }
  });
}

function setFeedback(text, { isError = false } = {}) {
  adminFeedback.textContent = text;
  adminFeedback.className = isError ? 'admin-feedback is-error' : 'admin-feedback';
}

function setSettingsFeedback(text, { isError = false } = {}) {
  settingsFeedback.textContent = text;
  settingsFeedback.className = isError ? 'settings-feedback is-error' : 'settings-feedback';
}

function formatSummaryNumber(value, decimals = 1) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '-';
  return Number.isInteger(num) ? String(num) : num.toFixed(decimals).replace(/\.?0+$/, '');
}

function updateSettingsSummary(settings) {
  settingsSummaryValues.textContent = [
    `${formatSummaryNumber(settings.batch_duration_seconds, 0)}d`,
    `${formatSummaryNumber(settings.spawn_interval_seconds, 1)}d`,
    `${formatSummaryNumber(settings.text_stroke_px, 1)}px`,
    `${formatSummaryNumber(settings.font_scale, 2)}x`,
  ].join(' · ');
}

function populateSettingsForm(settings, { updateTimestamp = true } = {}) {
  SETTING_FIELDS.forEach((field) => {
    const val = settings[field.key];
    if (val === undefined || val === null) return;
    field.input.value = String(val);
    field.range.value = String(val);
  });

  updateSettingsSummary(settings);

  if (updateTimestamp) {
    settingsUpdatedAt.textContent = settings.updated_at
      ? `Terakhir diubah: ${formatDateTime(settings.updated_at)}`
      : '';
  }
}

function isMissingSettingsRpcError(error) {
  const code = error?.code || '';
  const msg = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return (
    code === 'PGRST202'
    || code === '42P01'
    || msg.includes('admin_get_projection_settings')
    || msg.includes('admin_update_projection_settings')
    || msg.includes('projection_settings')
  );
}

function isAuthError(error) {
  const code = error?.code || '';
  if (code === 'PGRST202' || code === '42P01') return false;
  if (isMissingRpcError(error) || isMissingSettingsRpcError(error)) return false;
  const msg = `${error?.message || ''}`.toLowerCase();
  return code === '42501' || msg.includes('password admin salah');
}

function isMissingRpcError(error) {
  const msg = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return (
    error?.code === 'PGRST202'
    || msg.includes('admin_list_messages')
    || msg.includes('admin_moderate_message')
    || msg.includes('admin_feature_message')
  );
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

  updateCharacterCounts();
}

function updateCharacterCounts() {
  const counts = { all: 0, 1: 0, 2: 0, 3: 0, 4: 0 };

  for (const msg of state.messages) {
    if (state.filter !== 'all' && msg.queue_status !== state.filter) continue;
    counts.all += 1;
    if (counts[msg.karakter_id] !== undefined) {
      counts[msg.karakter_id] += 1;
    }
  }

  Object.entries(counts).forEach(([key, value]) => {
    if (charCountEls[key]) {
      charCountEls[key].textContent = String(value);
    }
  });
}

function getFilteredMessages() {
  const query = state.search.trim().toLowerCase();

  const list = state.messages.filter((msg) => {
    if (state.filter !== 'all' && msg.queue_status !== state.filter) {
      return false;
    }
    if (state.characterFilter !== 'all' && String(msg.karakter_id) !== state.characterFilter) {
      return false;
    }
    if (!query) return true;
    const namaMatch = (msg.nama || '').toLowerCase().includes(query);
    const pesanMatch = (msg.pesan || '').toLowerCase().includes(query);
    return namaMatch || pesanMatch;
  });

  if (state.filter === 'queued') {
    return list.sort((a, b) => {
      const aTime = new Date(a.display_requested_at || a.moderated_at || a.created_at || 0).getTime();
      const bTime = new Date(b.display_requested_at || b.moderated_at || b.created_at || 0).getTime();
      if (bTime !== aTime) return bTime - aTime;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });
  }

  return list;
}

function createActionButton(label, className, onClick, isBusy) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `action-btn ${className}`;
  btn.textContent = isBusy ? '...' : label;
  btn.disabled = isBusy;
  btn.addEventListener('click', onClick);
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
    timeEl.textContent = msg.queue_status === 'queued' && msg.moderated_at
      ? `ACC ${formatDateTime(msg.moderated_at)}`
      : formatDateTime(msg.created_at);

    meta.append(nameEl, badge, charTag, timeEl);

    if (msg.queue_status === 'queued' && msg.display_requested_at) {
      const featuredBadge = document.createElement('span');
      featuredBadge.className = 'msg-badge badge-featured';
      featuredBadge.textContent = `Dipilih Tampil ${formatDateTime(msg.display_requested_at)}`;
      meta.appendChild(featuredBadge);
    }

    const textEl = document.createElement('p');
    textEl.className = 'msg-text';
    textEl.textContent = msg.pesan || '';

    content.append(meta, textEl);

    const moderation = evaluateMessageModeration(msg.pesan);
    if (moderation.matchedWords.length > 0) {
      const flagNote = document.createElement('p');
      flagNote.className = 'msg-flag-note';
      flagNote.textContent = `Terdeteksi bad word: ${moderation.matchedWords.join(', ')}`;
      content.appendChild(flagNote);
    }

    const actions = document.createElement('div');
    actions.className = 'msg-actions';
    const isBusy = state.busyIds.has(msg.id);

    if (msg.queue_status === 'pending') {
      actions.append(
        createActionButton('ACC', 'action-acc', () => handleModerate(msg.id, 'queued'), isBusy),
        createActionButton('Tolak', 'action-reject', () => handleModerate(msg.id, 'rejected'), isBusy),
      );
    } else if (msg.queue_status === 'queued') {
      actions.append(
        createActionButton('Tampilkan', 'action-feature', () => handleFeatureMessage(msg.id), isBusy),
        createActionButton('Tarik dari Layar', 'action-reject', () => handleModerate(msg.id, 'rejected'), isBusy),
      );
    } else if (msg.queue_status === 'rejected') {
      actions.append(
        createActionButton('ACC', 'action-acc', () => handleModerate(msg.id, 'queued'), isBusy),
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

  const previousStatus = state.messages.find((item) => item.id === messageId)?.queue_status;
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

    let actionWord = 'diperbarui.';
    if (decision === 'queued') {
      actionWord = 'di-ACC dan masuk antrean layar.';
    } else if (previousStatus === 'queued') {
      actionWord = 'ditarik dari layar (dipindah ke Ditolak).';
    } else {
      actionWord = 'ditolak.';
    }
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

async function handleFeatureMessage(messageId) {
  if (!supabase || !state.password || state.busyIds.has(messageId)) return;

  state.busyIds.add(messageId);
  renderMessages();
  setFeedback('');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const { data, error } = await supabase
      .rpc('admin_feature_message', {
        p_password: state.password,
        p_id: messageId,
      })
      .abortSignal(controller.signal);

    if (error) throw error;

    const updated = Array.isArray(data) ? data[0] : data;
    if (updated) {
      state.messages = state.messages.map((item) => (item.id === updated.id ? updated : item));
    } else {
      await fetchMessages(state.password, { silent: true });
    }

    setFeedback(`Pesan #${messageId} dipilih untuk ditampilkan di layar.`);
  } catch (error) {
    console.error('Gagal memilih pesan untuk ditampilkan:', error?.code, error?.message, error);
    if (isMissingRpcError(error)) {
      setFeedback(
        'Fungsi admin_feature_message belum ada di Supabase. Jalankan ulang supabase/schema.sql.',
        { isError: true },
      );
    } else if (isAuthError(error)) {
      logout('Sesi password tidak valid. Silakan login ulang.');
      return;
    } else {
      setFeedback('Gagal memilih pesan untuk ditampilkan. Periksa koneksi lalu coba lagi.', { isError: true });
    }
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
  setSettingsFeedback('');
  fetchProjectionSettings(password);
  startAutoRefresh();
}

function logout(message = '') {
  stopAutoRefresh();
  state.password = '';
  state.messages = [];
  state.busyIds.clear();
  state.isSavingSettings = false;
  sessionStorage.removeItem(SESSION_KEY);
  dashboardView.hidden = true;
  logoutButton.hidden = true;
  loginView.hidden = false;
  loginForm.reset();
  setSettingsFeedback('');
  settingsUpdatedAt.textContent = '';
  loginError.textContent = message;
  passwordInput.focus();
}

async function fetchProjectionSettings(passwordToUse) {
  if (!supabase || !passwordToUse) return;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const { data, error } = await supabase
      .rpc('admin_get_projection_settings', { p_password: passwordToUse })
      .abortSignal(controller.signal);

    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    if (row) {
      populateSettingsForm(row);
    }
  } catch (error) {
    console.error('Gagal memuat pengaturan proyeksi:', error?.code, error?.message, error);
    if (isMissingSettingsRpcError(error)) {
      setSettingsFeedback(
        'Tabel/fungsi projection_settings belum ada di Supabase. Jalankan ulang supabase/schema.sql.',
        { isError: true },
      );
    } else if (isAuthError(error)) {
      logout('Sesi admin berakhir. Silakan login ulang.');
      return;
    } else {
      const detail = error?.message ? ` (${error.message})` : '';
      setSettingsFeedback(`Gagal memuat pengaturan proyeksi.${detail}`, { isError: true });
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function handleSaveProjectionSettings(event) {
  event.preventDefault();
  if (!supabase || !state.password || state.isSavingSettings) return;

  const payload = { p_password: state.password };
  const preview = {};

  for (const field of SETTING_FIELDS) {
    const value = Number(field.input.value);
    if (!Number.isFinite(value) || value < field.min || value > field.max) {
      setSettingsFeedback(
        `${field.label} harus antara ${field.min} sampai ${field.max}.`,
        { isError: true },
      );
      field.input.focus();
      return;
    }
    payload[`p_${field.key}`] = value;
    preview[field.key] = value;
  }

  state.isSavingSettings = true;
  settingsSaveButton.disabled = true;
  settingsSaveButton.textContent = 'Menyimpan...';
  setSettingsFeedback('');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const { data, error } = await supabase
      .rpc('admin_update_projection_settings', payload)
      .abortSignal(controller.signal);

    if (error) throw error;
    const updated = Array.isArray(data) ? data[0] : data;
    if (updated) {
      populateSettingsForm(updated);
    } else {
      populateSettingsForm(preview, { updateTimestamp: false });
    }
    setSettingsFeedback('Pengaturan proyeksi berhasil disimpan.');
  } catch (error) {
    console.error('Gagal menyimpan pengaturan proyeksi:', error?.code, error?.message, error);
    if (isMissingSettingsRpcError(error)) {
      setSettingsFeedback(
        'Tabel/fungsi projection_settings belum ada di Supabase. Jalankan ulang supabase/schema.sql.',
        { isError: true },
      );
    } else if (isAuthError(error)) {
      logout('Sesi admin berakhir. Silakan login ulang.');
      return;
    } else if (error.name === 'AbortError') {
      setSettingsFeedback('Koneksi timeout saat menyimpan pengaturan.', { isError: true });
    } else {
      const detail = error?.message ? ` (${error.message})` : '';
      setSettingsFeedback(`Gagal menyimpan pengaturan proyeksi.${detail}`, { isError: true });
    }
  } finally {
    clearTimeout(timeout);
    state.isSavingSettings = false;
    settingsSaveButton.disabled = false;
    settingsSaveButton.textContent = 'Simpan Pengaturan';
  }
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

charFilterButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.characterFilter = btn.dataset.character || 'all';
    charFilterButtons.forEach((other) => {
      const active = other === btn;
      other.classList.toggle('is-active', active);
      other.setAttribute('aria-pressed', String(active));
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
    await Promise.all([
      fetchMessages(state.password),
      fetchProjectionSettings(state.password),
    ]);
    setFeedback('Daftar pesan & pengaturan diperbarui.');
  } catch (error) {
    if (isAuthError(error)) {
      logout('Sesi tidak valid. Silakan login ulang.');
      return;
    }
    setFeedback('Gagal memuat ulang daftar pesan.', { isError: true });
  }
});

SETTING_FIELDS.forEach((field) => {
  field.range.addEventListener('input', () => {
    field.input.value = field.range.value;
  });

  field.input.addEventListener('input', () => {
    const val = Number(field.input.value);
    if (Number.isFinite(val)) {
      field.range.value = String(Math.min(field.max, Math.max(field.min, val)));
    }
  });
});

settingsForm.addEventListener('submit', handleSaveProjectionSettings);

settingsResetButton.addEventListener('click', () => {
  populateSettingsForm(DEFAULT_PROJECTION_SETTINGS, { updateTimestamp: false });
  setSettingsFeedback('Nilai default diisi. Klik "Simpan Pengaturan" untuk menerapkan.');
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
