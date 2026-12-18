import { createClient } from '@supabase/supabase-js';
import './style.css';

// Edit these values to change the maximum input lengths.
const MAX_NAME_LENGTH = 20;
const MAX_MESSAGE_LENGTH = 100;
const SUBMIT_COOLDOWN_MS = 3000;
const REQUEST_TIMEOUT_MS = 15000;

const form = document.querySelector('#message-form');
const nameInput = document.querySelector('#nama');
const messageInput = document.querySelector('#pesan');
const nameError = document.querySelector('#nama-error');
const messageError = document.querySelector('#pesan-error');
const count = document.querySelector('#character-count');
const submitButton = document.querySelector('#submit-button');
const formFeedback = document.querySelector('#form-feedback');
const successPanel = document.querySelector('#success-panel');
const sendAgainButton = document.querySelector('#send-again-button');
const cooldownNote = document.querySelector('#cooldown-note');

nameInput.maxLength = MAX_NAME_LENGTH;
messageInput.maxLength = MAX_MESSAGE_LENGTH;
count.textContent = `0/${MAX_MESSAGE_LENGTH}`;

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

let isSubmitting = false;
let cooldownUntil = 0;
let cooldownTimer;

function updateMessageCount() {
  count.textContent = `${messageInput.value.length}/${MAX_MESSAGE_LENGTH}`;
}

function clearErrors() {
  nameError.textContent = '';
  messageError.textContent = '';
  nameInput.removeAttribute('aria-invalid');
  messageInput.removeAttribute('aria-invalid');
  formFeedback.textContent = '';
  formFeedback.className = 'form-feedback';
}

function setLoading(loading) {
  submitButton.disabled = loading;
  submitButton.classList.toggle('is-loading', loading);
  submitButton.querySelector('.button-label').textContent = loading ? 'Mengirim...' : 'Kirim pesan';
  submitButton.querySelector('.button-arrow').hidden = loading;
}

function startCooldown() {
  cooldownUntil = Date.now() + SUBMIT_COOLDOWN_MS;
  sendAgainButton.disabled = true;

  const updateCooldown = () => {
    const remaining = Math.ceil((cooldownUntil - Date.now()) / 1000);
    if (remaining <= 0) {
      sendAgainButton.disabled = false;
      cooldownNote.textContent = '';
      clearInterval(cooldownTimer);
      return;
    }

    cooldownNote.textContent = `Kamu bisa mengirim lagi dalam ${remaining} detik.`;
  };

  updateCooldown();
  clearInterval(cooldownTimer);
  cooldownTimer = setInterval(updateCooldown, 250);
}

function showFailure(message) {
  formFeedback.textContent = message;
  formFeedback.className = 'form-feedback is-error';
}

messageInput.addEventListener('input', updateMessageCount);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (isSubmitting || Date.now() < cooldownUntil) return;

  clearErrors();
  const nama = nameInput.value.trim();
  const pesan = messageInput.value.trim();
  let firstInvalidField;

  if (!nama) {
    nameError.textContent = 'Nama belum diisi.';
    nameInput.setAttribute('aria-invalid', 'true');
    firstInvalidField = nameInput;
  } else if (nama.length > MAX_NAME_LENGTH) {
    nameError.textContent = `Nama maksimal ${MAX_NAME_LENGTH} karakter.`;
    nameInput.setAttribute('aria-invalid', 'true');
    firstInvalidField = nameInput;
  }

  if (!pesan) {
    messageError.textContent = 'Pesan belum diisi.';
    messageInput.setAttribute('aria-invalid', 'true');
    firstInvalidField = firstInvalidField || messageInput;
  } else if (pesan.length > MAX_MESSAGE_LENGTH) {
    messageError.textContent = `Pesan maksimal ${MAX_MESSAGE_LENGTH} karakter.`;
    messageInput.setAttribute('aria-invalid', 'true');
    firstInvalidField = firstInvalidField || messageInput;
  }

  if (firstInvalidField) {
    firstInvalidField.focus();
    return;
  }

  if (!supabase) {
    showFailure('Supabase belum dikonfigurasi. Isi URL dan anon key di file .env, lalu mulai ulang server.');
    return;
  }

  isSubmitting = true;
  setLoading(true);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const { error } = await supabase
      .from('hari_ibu_messages')
      .insert({ nama, pesan })
      .abortSignal(controller.signal);

    if (error) throw error;

    form.reset();
    updateMessageCount();
    form.hidden = true;
    successPanel.hidden = false;
    startCooldown();
  } catch (error) {
    console.error('Gagal mengirim pesan Hari Ibu:', error);
    if (error.name === 'AbortError') {
      showFailure('Koneksi terlalu lama. Periksa jaringanmu, lalu coba kirim lagi.');
    } else {
      showFailure('Pesan belum terkirim. Periksa koneksi internetmu, lalu coba lagi.');
    }
  } finally {
    clearTimeout(timeout);
    isSubmitting = false;
    setLoading(false);
  }
});

sendAgainButton.addEventListener('click', () => {
  if (Date.now() < cooldownUntil) return;
  successPanel.hidden = true;
  form.hidden = false;
  clearErrors();
  nameInput.focus();
});
