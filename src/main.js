import { createClient } from '@supabase/supabase-js';
import { ASSETS, CHARACTERS } from './assets.js';
import { evaluateMessageModeration, sanitizeMessageInput } from './moderation.js';
import './style.css';

// Edit these values to change the maximum input lengths and request timings.
const MAX_NAME_LENGTH = 8;
const MAX_MESSAGE_LENGTH = 60;
const SUBMIT_COOLDOWN_MS = 3000;
const REQUEST_TIMEOUT_MS = 15000;

const stage = document.querySelector('#app-stage');
const screens = {
  home: document.querySelector('#screen-home'),
  form: document.querySelector('#screen-form'),
  pick: document.querySelector('#screen-pick'),
  result: document.querySelector('#screen-result'),
};

const startButton = document.querySelector('#start-button');
const form = document.querySelector('#message-form');
const nameInput = document.querySelector('#nama');
const messageInput = document.querySelector('#pesan');
const nameError = document.querySelector('#nama-error');
const messageError = document.querySelector('#pesan-error');
const count = document.querySelector('#character-count');

const pickPrevButton = document.querySelector('#pick-prev');
const pickNextButton = document.querySelector('#pick-next');
const pickSelectButton = document.querySelector('#pick-select');
const choiceImage = document.querySelector('#choice-image');
const pickerStage = document.querySelector('.picker-stage');

const resultWrap = document.querySelector('#result-character-wrap');
const resultCharacterImg = document.querySelector('#result-character-img');
const resultBubble = document.querySelector('#result-bubble');
const resultName = document.querySelector('#result-name');
const resultMessage = document.querySelector('#result-message');
const formFeedback = document.querySelector('#form-feedback');
const sendButton = document.querySelector('#send-button');
const sendButtonImg = document.querySelector('#send-button-img');
const homeButton = document.querySelector('#home-button');

const successModal = document.querySelector('#success-modal');
const closeSuccessButton = document.querySelector('#close-success-button');

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

const state = {
  currentScreen: 'home',
  selectedIndex: 2, // Default to character 3 (matches PICK CHARACTER.png preview)
  draftNama: '',
  draftPesan: '',
  isSubmitting: false,
  cooldownUntil: 0,
};

let badwordWarningTimer = null;

function showRealtimeBadwordWarning() {
  messageError.textContent = 'Kata kasar dihapus.';
  messageInput.setAttribute('aria-invalid', 'true');
  clearTimeout(badwordWarningTimer);
  badwordWarningTimer = setTimeout(() => {
    if (messageError.textContent === 'Kata kasar dihapus.') {
      messageError.textContent = '';
      messageInput.removeAttribute('aria-invalid');
    }
  }, 3500);
}

function handleMessageInput() {
  const original = messageInput.value;
  const cursor = typeof messageInput.selectionStart === 'number'
    ? messageInput.selectionStart
    : original.length;

  const { cleanedText, didRemove } = sanitizeMessageInput(original);
  if (didRemove) {
    const { cleanedText: cleanedBeforeCursor } = sanitizeMessageInput(original.slice(0, cursor));
    messageInput.value = cleanedText;
    const nextCursor = Math.min(cleanedText.length, cleanedBeforeCursor.length);
    if (document.activeElement === messageInput) {
      messageInput.setSelectionRange(nextCursor, nextCursor);
    }
    showRealtimeBadwordWarning();
  }

  updateMessageCount();
}

function hydrateAssets() {
  stage.style.setProperty('--bg-sky', `url("${ASSETS.bgFix}")`);

  document.querySelectorAll('[data-asset]').forEach((img) => {
    const key = img.getAttribute('data-asset');
    if (ASSETS[key]) {
      img.src = ASSETS[key];
    }
  });

  // Preload sending button and character illustrations for instant transitions.
  const preloadSending = new Image();
  preloadSending.src = ASSETS.sendingBtn;
  CHARACTERS.forEach((char) => {
    const preloadChoice = new Image();
    preloadChoice.src = char.choiceImg;
    const preloadResult = new Image();
    preloadResult.src = char.resultImg;
  });
}

function updateMessageCount() {
  count.textContent = `${messageInput.value.length}/${MAX_MESSAGE_LENGTH}`;
}

function clearFormErrors() {
  clearTimeout(badwordWarningTimer);
  nameError.textContent = '';
  messageError.textContent = '';
  nameInput.removeAttribute('aria-invalid');
  messageInput.removeAttribute('aria-invalid');
}

function clearSendFeedback() {
  formFeedback.textContent = '';
  formFeedback.className = 'form-feedback';
}

function showSendFailure(message) {
  formFeedback.textContent = message;
  formFeedback.className = 'form-feedback is-error';
}

function setSubmitting(loading) {
  state.isSubmitting = loading;
  sendButton.disabled = loading;
  sendButton.setAttribute('aria-label', loading ? 'Sending...' : 'Send');
  sendButtonImg.src = loading ? ASSETS.sendingBtn : ASSETS.sendBtn;
  sendButtonImg.alt = loading ? 'Sending...' : 'Send';
}

function renderPicker(direction = null) {
  const char = CHARACTERS[state.selectedIndex];
  choiceImage.src = char.choiceImg;
  choiceImage.alt = char.label;
  pickSelectButton.setAttribute('aria-label', `Select ${char.label}`);

  choiceImage.classList.remove('swap-up', 'swap-down');
  if (direction) {
    // Force reflow so the directional animation replays cleanly.
    void choiceImage.offsetWidth;
    choiceImage.classList.add(direction === 'up' ? 'swap-up' : 'swap-down');
  }
}

function renderResult() {
  const char = CHARACTERS[state.selectedIndex];
  const displayName = state.draftNama.toUpperCase();
  const displayMessage = state.draftPesan;

  resultWrap.setAttribute('data-character', String(char.id));
  resultCharacterImg.src = char.resultImg;
  resultCharacterImg.alt = `${char.label} holding your Mother's Day message`;

  resultName.textContent = displayName;
  resultMessage.textContent = displayMessage;

  resultBubble.classList.remove('is-medium', 'is-long');
  if (displayMessage.length > 44) {
    resultBubble.classList.add('is-long');
  } else if (displayMessage.length > 28) {
    resultBubble.classList.add('is-medium');
  }
}

function goToScreen(target, { pushHistory = true } = {}) {
  if (!screens[target]) return;

  Object.entries(screens).forEach(([key, section]) => {
    section.hidden = key !== target;
    if (key === target) {
      section.scrollTop = 0;
    }
  });

  state.currentScreen = target;

  if (target === 'pick') {
    renderPicker();
  } else if (target === 'result') {
    clearSendFeedback();
    renderResult();
  }

  if (pushHistory) {
    history.pushState({ screen: target }, '', `#${target}`);
  }
}

function cycleCharacter(step) {
  const total = CHARACTERS.length;
  state.selectedIndex = (state.selectedIndex + step + total) % total;
  renderPicker(step < 0 ? 'up' : 'down');
}

function validateFormInputs() {
  clearFormErrors();
  const sanitized = sanitizeMessageInput(messageInput.value);
  if (sanitized.didRemove) {
    messageInput.value = sanitized.cleanedText;
    updateMessageCount();
  }

  const nama = nameInput.value.trim();
  const pesan = messageInput.value.trim();
  let firstInvalid = null;

  if (!nama) {
    nameError.textContent = 'Nama belum diisi.';
    nameInput.setAttribute('aria-invalid', 'true');
    firstInvalid = nameInput;
  } else if (nama.length > MAX_NAME_LENGTH) {
    nameError.textContent = `Nama maksimal ${MAX_NAME_LENGTH} karakter.`;
    nameInput.setAttribute('aria-invalid', 'true');
    firstInvalid = nameInput;
  }

  if (!pesan) {
    messageError.textContent = sanitized.didRemove
      ? 'Tulis pesan yang sopan.'
      : 'Pesan belum diisi.';
    messageInput.setAttribute('aria-invalid', 'true');
    firstInvalid = firstInvalid || messageInput;
  } else if (pesan.length > MAX_MESSAGE_LENGTH) {
    messageError.textContent = `Pesan maksimal ${MAX_MESSAGE_LENGTH} karakter.`;
    messageInput.setAttribute('aria-invalid', 'true');
    firstInvalid = firstInvalid || messageInput;
  }

  if (firstInvalid) {
    firstInvalid.focus();
    return null;
  }

  if (sanitized.didRemove) {
    showRealtimeBadwordWarning();
  }

  return { nama, pesan };
}

function isKarakterSchemaMismatch(error) {
  const code = error?.code || '';
  const message = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`.toLowerCase();
  if (code === '42501') return true;
  if (code === '23514' && message.includes('projection_state')) return true;
  if (message.includes('karakter_id') && (message.includes('permission') || message.includes('policy') || message.includes('column'))) {
    return true;
  }
  return false;
}

async function insertMessage(payload, signal) {
  return supabase
    .from('hari_ibu_messages')
    .insert(payload)
    .abortSignal(signal);
}

async function handleSend() {
  if (state.isSubmitting) return;

  if (Date.now() < state.cooldownUntil) {
    const remaining = Math.ceil((state.cooldownUntil - Date.now()) / 1000);
    showSendFailure(`Tunggu ${remaining} detik sebelum mengirim pesan lagi.`);
    return;
  }

  if (!state.draftNama || !state.draftPesan) {
    goToScreen('form');
    return;
  }

  if (!supabase) {
    showSendFailure('Supabase belum dikonfigurasi. Isi URL dan anon key di file .env, lalu mulai ulang server.');
    return;
  }

  clearSendFeedback();

  const moderation = evaluateMessageModeration(state.draftPesan);
  if (moderation.decision === 'delete') {
    showSendFailure('Pesan otomatis dihapus karena mengandung kata yang tidak pantas. Silakan ubah kata-katamu.');
    return;
  }

  setSubmitting(true);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const selectedChar = CHARACTERS[state.selectedIndex];

  try {
    const { error } = await insertMessage(
      {
        nama: state.draftNama,
        pesan: state.draftPesan,
        karakter_id: selectedChar.id,
      },
      controller.signal,
    );

    if (error) throw error;

    state.cooldownUntil = Date.now() + SUBMIT_COOLDOWN_MS;
    successModal.hidden = false;
    closeSuccessButton.focus();
  } catch (error) {
    console.error('Gagal mengirim pesan Hari Ibu:', error);
    if (error.name === 'AbortError') {
      showSendFailure('Koneksi terlalu lama. Periksa jaringanmu, lalu coba kirim lagi.');
    } else if (isKarakterSchemaMismatch(error)) {
      showSendFailure('Database Supabase belum diperbarui. Jalankan ulang supabase/schema.sql di SQL Editor Supabase.');
    } else {
      showSendFailure('Pesan belum terkirim. Periksa koneksi internetmu, lalu coba lagi.');
    }
  } finally {
    clearTimeout(timeout);
    setSubmitting(false);
  }
}

function resetToHome() {
  successModal.hidden = true;
  form.reset();
  state.draftNama = '';
  state.draftPesan = '';
  state.selectedIndex = 2;
  clearFormErrors();
  clearSendFeedback();
  updateMessageCount();
  goToScreen('home');
}

// Initialization
hydrateAssets();
nameInput.maxLength = MAX_NAME_LENGTH;
messageInput.maxLength = MAX_MESSAGE_LENGTH;
updateMessageCount();
history.replaceState({ screen: 'home' }, '', '#home');

// Screen 1 -> Screen 2
startButton.addEventListener('click', () => {
  goToScreen('form');
  nameInput.focus();
});

// Screen 2 validation & -> Screen 3
messageInput.addEventListener('input', handleMessageInput);

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const validated = validateFormInputs();
  if (!validated) return;

  state.draftNama = validated.nama;
  state.draftPesan = validated.pesan;
  goToScreen('pick');
});

// Screen 3 cycling & -> Screen 4
pickPrevButton.addEventListener('click', () => cycleCharacter(-1));
pickNextButton.addEventListener('click', () => cycleCharacter(1));
pickSelectButton.addEventListener('click', () => goToScreen('result'));

// Touch swipe support on character picker
let touchStartY = null;
pickerStage.addEventListener('touchstart', (event) => {
  if (event.touches.length === 1) {
    touchStartY = event.touches[0].clientY;
  }
}, { passive: true });

pickerStage.addEventListener('touchend', (event) => {
  if (touchStartY === null || event.changedTouches.length !== 1) return;
  const deltaY = event.changedTouches[0].clientY - touchStartY;
  touchStartY = null;
  if (Math.abs(deltaY) < 36) return;
  cycleCharacter(deltaY > 0 ? -1 : 1);
}, { passive: true });

// Keyboard support for character picker & modal
document.addEventListener('keydown', (event) => {
  if (!successModal.hidden && event.key === 'Escape') {
    resetToHome();
    return;
  }

  if (state.currentScreen === 'pick' && successModal.hidden) {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      cycleCharacter(-1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      cycleCharacter(1);
    }
  }
});

// Screen 4 actions
sendButton.addEventListener('click', handleSend);
homeButton.addEventListener('click', resetToHome);

// Screen 5 modal close -> Home
closeSuccessButton.addEventListener('click', resetToHome);

// Browser back button support across screens
window.addEventListener('popstate', (event) => {
  if (!successModal.hidden) {
    successModal.hidden = true;
  }
  const target = event.state?.screen;
  if (target && screens[target]) {
    goToScreen(target, { pushHistory: false });
  } else {
    goToScreen('home', { pushHistory: false });
  }
});
