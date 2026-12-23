// صيدلية البيت v3 — قفل اختياري برمز PIN
import { hashPin, randomSalt, saveSecurity } from './storage.js';

export function initLockController(securityState, { onToast }) {
  const screen = document.getElementById('lockScreen');
  const titleEl = document.getElementById('lockTitle');
  const subEl = document.getElementById('lockSub');
  const dotsWrap = document.getElementById('pinDots');
  const errEl = document.getElementById('pinError');
  const cancelBtn = document.getElementById('lockCancelBtn');
  const pad = document.getElementById('pinPad');

  let mode = 'unlock';
  let buffer = '';
  let firstPin = '';

  const hasPin = () => Boolean(securityState.pinHash && securityState.pinSalt);

  function renderDots() {
    dotsWrap.innerHTML = [0, 1, 2, 3]
      .map(i => `<span class="pin-dot${i < buffer.length ? ' filled' : ''}"></span>`)
      .join('');
  }

  function open(nextMode) {
    mode = nextMode;
    buffer = '';
    errEl.textContent = '';
    if (mode === 'unlock') {
      titleEl.textContent = 'صيدلية البيت مقفلة';
      subEl.textContent = 'أدخل رمز الدخول المكون من 4 أرقام';
      cancelBtn.hidden = true;
    } else if (mode === 'setup-1') {
      firstPin = '';
      titleEl.textContent = 'تعيين رمز قفل';
      subEl.textContent = 'اختر رمزًا جديدًا من 4 أرقام';
      cancelBtn.hidden = false;
    } else if (mode === 'setup-2') {
      titleEl.textContent = 'تأكيد رمز القفل';
      subEl.textContent = 'أعد إدخال الرمز نفسه للتأكيد';
      cancelBtn.hidden = false;
    } else if (mode === 'remove') {
      titleEl.textContent = 'إلغاء القفل';
      subEl.textContent = 'أدخل الرمز الحالي لإلغاء القفل';
      cancelBtn.hidden = false;
    }
    renderDots();
    screen.classList.add('open');
  }

  function close() {
    buffer = '';
    firstPin = '';
    errEl.textContent = '';
    screen.classList.remove('open');
  }

  async function submit() {
    if (mode === 'unlock') {
      const h = await hashPin(buffer, securityState.pinSalt);
      if (h === securityState.pinHash) close();
      else {
        errEl.textContent = 'الرمز غير صحيح.';
        buffer = '';
        renderDots();
      }
      return;
    }
    if (mode === 'setup-1') {
      firstPin = buffer;
      open('setup-2');
      return;
    }
    if (mode === 'setup-2') {
      if (buffer !== firstPin) {
        open('setup-1');
        errEl.textContent = 'الرمزان غير متطابقين. حاول مجددًا.';
        return;
      }
      const salt = randomSalt();
      securityState.pinSalt = salt;
      securityState.pinHash = await hashPin(buffer, salt);
      saveSecurity(securityState);
      close();
      refreshUI();
      onToast('تم تفعيل قفل التطبيق بنجاح');
      return;
    }
    if (mode === 'remove') {
      const h = await hashPin(buffer, securityState.pinSalt);
      if (h !== securityState.pinHash) {
        errEl.textContent = 'الرمز الحالي غير صحيح.';
        buffer = '';
        renderDots();
        return;
      }
      securityState.pinHash = null;
      securityState.pinSalt = null;
      saveSecurity(securityState);
      close();
      refreshUI();
      onToast('تم إلغاء قفل التطبيق');
    }
  }

  pad.addEventListener('click', e => {
    const btn = e.target.closest('button[data-key]');
    if (!btn) return;
    const k = btn.dataset.key;
    errEl.textContent = '';
    if (k === 'back') { buffer = buffer.slice(0, -1); renderDots(); return; }
    if (k === 'clear') { buffer = ''; renderDots(); return; }
    if (buffer.length < 4 && /^\d$/.test(k)) {
      buffer += k;
      renderDots();
      if (buffer.length === 4) setTimeout(submit, 110);
    }
  });

  document.addEventListener('keydown', e => {
    if (!screen.classList.contains('open')) return;
    if (/^\d$/.test(e.key) && buffer.length < 4) {
      buffer += e.key;
      renderDots();
      if (buffer.length === 4) setTimeout(submit, 110);
    } else if (e.key === 'Backspace') {
      buffer = buffer.slice(0, -1);
      renderDots();
    } else if (e.key === 'Escape' && mode !== 'unlock') {
      close();
    }
  });

  cancelBtn.addEventListener('click', close);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && hasPin() && securityState.autoLock) {
      open('unlock');
    }
  });

  function refreshUI() {
    const enabled = hasPin();
    const status = document.getElementById('pinStatusText');
    const setupBtn = document.getElementById('pinSetupBtn');
    const removeBtn = document.getElementById('pinRemoveBtn');
    if (status) status.textContent = enabled ? 'مفعّل — يُطلب الرمز عند الفتح' : 'غير مفعّل';
    if (setupBtn) setupBtn.textContent = enabled ? 'تغيير الرمز' : 'تفعيل رمز القفل';
    if (removeBtn) removeBtn.hidden = !enabled;
  }

  refreshUI();
  if (hasPin()) open('unlock');

  return {
    hasPin,
    startSetup: () => open('setup-1'),
    startRemove: () => open('remove'),
    lockNow: () => hasPin() && open('unlock'),
    refreshUI
  };
}
