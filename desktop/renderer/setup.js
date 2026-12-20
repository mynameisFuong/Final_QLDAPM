'use strict';

const desktopApi = window.martechDesktop;
const urlInput = document.getElementById('app-url-input');
const urlForm = document.getElementById('url-form');
const offlineBanner = document.getElementById('offline-banner');
const offlineReason = document.getElementById('offline-reason');
const formError = document.getElementById('form-error');
const retryBtn = document.getElementById('retry-btn');
const saveBtn = document.getElementById('save-btn');
const resetBtn = document.getElementById('reset-btn');
const titleNode = document.getElementById('page-title');

function showError(message) {
  if (!message) {
    formError.hidden = true;
    formError.textContent = '';
    return;
  }
  formError.textContent = message.replace(/^Error invoking remote method '[^']+': Error: /, '');
  formError.hidden = false;
}

function setBusy(busy) {
  saveBtn.disabled = busy;
  retryBtn.disabled = busy;
  resetBtn.disabled = busy;
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode') || 'setup';
  const reason = params.get('reason');
  const state = await desktopApi.getState();

  urlInput.value = state.appUrl || state.defaultAppUrl || '';
  resetBtn.hidden = !state.defaultAppUrl || state.appUrl === state.defaultAppUrl;

  if (mode === 'offline' && state.appUrl) {
    titleNode.textContent = 'Mất kết nối tới Martech100';
    offlineBanner.hidden = false;
    offlineReason.textContent = reason
      ? `Địa chỉ: ${state.appUrl} — ${reason}`
      : `Không thể tải trang từ ${state.appUrl}. Kiểm tra mạng hoặc xem máy chủ đã chạy chưa.`;
    retryBtn.hidden = false;
  }
}

for (const chip of document.querySelectorAll('[data-preset]')) {
  chip.addEventListener('click', () => {
    urlInput.value = chip.getAttribute('data-preset') || '';
    showError('');
  });
}

retryBtn.addEventListener('click', async () => {
  showError('');
  setBusy(true);
  try {
    await desktopApi.retryConnect();
  } catch (err) {
    showError(err?.message || 'Không kết nối lại được.');
    setBusy(false);
  }
});

resetBtn.addEventListener('click', async () => {
  showError('');
  setBusy(true);
  try {
    await desktopApi.resetAppUrl();
  } catch (err) {
    showError(err?.message || 'Không khôi phục được địa chỉ mặc định.');
    setBusy(false);
  }
});

urlForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  showError('');
  setBusy(true);
  try {
    await desktopApi.saveAppUrl(urlInput.value);
  } catch (err) {
    showError(err?.message || 'Không thể lưu địa chỉ máy chủ.');
    setBusy(false);
  }
});

void init();
