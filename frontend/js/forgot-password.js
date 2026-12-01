// Нууц үг сэргээх — 6 оронтой баталгаажуулах кодоор (UC-04.2, FR-14)
//   1-р алхам: имэйл → сервер код илгээнэ
//   2-р алхам: имэйлээр ирсэн кодыг оруулна → сервер шалгана
//   3-р алхам: шинэ нууц үг → сервер кодыг дахин шалгаад нууц үгийг солино
// Имэйл, кодыг зөвхөн энэ хуудасны санах ойд (хувьсагчид) хадгална.

const msg = document.getElementById('msg');
const forms = {
  email: document.getElementById('step-email'),
  code: document.getElementById('step-code'),
  password: document.getElementById('step-password'),
};
const codeInput = document.getElementById('code');
const resendBtn = document.getElementById('resend-btn');

let email = '';      // 1-р алхамд оруулсан имэйл
let code = '';       // 2-р алхамд зөв гэж батлагдсан код
let resendTimer = null;

// Алхам солих: тухайн маягтыг харуулж, дээрх заагчийг шинэчилнэ
function showStep(name) {
  const order = ['email', 'code', 'password'];
  Object.entries(forms).forEach(([key, f]) => f.classList.toggle('hidden', key !== name));
  document.querySelectorAll('#steps li').forEach((li, i) => {
    li.classList.toggle('active', i === order.indexOf(name));
    li.classList.toggle('done', i < order.indexOf(name));
  });
  msg.className = 'message';
  const first = forms[name].querySelector('input');
  if (first) first.focus();
}

// "Дахин илгээх" товчийг 60 секунд түгжинэ (сервер ч 1 минутад нэг л код илгээнэ)
function startResendCountdown() {
  clearInterval(resendTimer);
  let left = 60;
  resendBtn.disabled = true;
  resendBtn.textContent = `Код дахин илгээх (${left})`;
  resendTimer = setInterval(() => {
    left -= 1;
    resendBtn.textContent = `Код дахин илгээх (${left})`;
    if (left <= 0) {
      clearInterval(resendTimer);
      resendBtn.disabled = false;
      resendBtn.textContent = 'Код дахин илгээх';
    }
  }, 1000);
}

// Код илгээх хүсэлт (1-р алхам болон "дахин илгээх")
async function requestCode() {
  const data = await api('/api/auth/forgot-password', 'POST', { email });
  document.getElementById('email-shown').textContent = email;
  startResendCountdown();
  return data;
}

// ----- 1-р алхам: имэйл -----
forms.email.addEventListener('submit', async (e) => {
  e.preventDefault();
  email = document.getElementById('email').value.trim();
  if (!isValidEmail(email)) {
    showMessage(msg, 'Имэйл хаягаа зөв оруулна уу.');
    return;
  }
  const btn = document.getElementById('send-btn');
  btn.disabled = true;
  btn.textContent = 'Илгээж байна...';
  try {
    await requestCode();
    codeInput.value = '';
    showStep('code');
  } catch (err) {
    showMessage(msg, err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Код авах';
  }
});

// ----- 2-р алхам: код -----

// Зөвхөн цифр үлдээнэ ("123 456" гэж хуулж тавьсан ч болно). 6 цифр бүрдмэгц автоматаар шалгана.
codeInput.addEventListener('input', () => {
  const digits = codeInput.value.replace(/\D/g, '').slice(0, 6);
  codeInput.value = digits;
  if (digits.length === 6) forms.code.requestSubmit();
});

forms.code.addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = codeInput.value.replace(/\D/g, '');
  if (value.length !== 6) {
    showMessage(msg, '6 оронтой кодоо оруулна уу.');
    return;
  }
  const btn = document.getElementById('verify-btn');
  if (btn.disabled) return; // автомат болон гараар илгээх давхцахаас сэргийлнэ
  btn.disabled = true;
  try {
    await api('/api/auth/verify-reset-code', 'POST', { email, code: value });
    code = value;
    showStep('password');
  } catch (err) {
    showMessage(msg, err.message);
    codeInput.select();
  } finally {
    btn.disabled = false;
  }
});

resendBtn.addEventListener('click', async () => {
  try {
    await requestCode();
    codeInput.value = '';
    codeInput.focus();
    showMessage(msg, 'Шинэ код илгээлээ. Өмнөх код хүчингүй болсон.', 'success');
  } catch (err) {
    showMessage(msg, err.message);
  }
});

document.getElementById('change-email').addEventListener('click', () => {
  clearInterval(resendTimer);
  showStep('email');
});

// ----- 3-р алхам: шинэ нууц үг -----

// Нууц үг харуулах / нуух 👁
document.querySelectorAll('.toggle-password').forEach((b) => {
  b.addEventListener('click', () => {
    const input = document.getElementById(b.dataset.target);
    input.type = input.type === 'password' ? 'text' : 'password';
  });
});

forms.password.addEventListener('submit', async (e) => {
  e.preventDefault();
  const password = document.getElementById('password').value;
  // Хөтөч дээр урьдчилан шалгах (сервер дахин шалгана)
  if (!isStrongPassword(password)) {
    showMessage(msg, 'Нууц үг 8-аас дээш тэмдэгттэй, үсэг болон тоо агуулсан байх ёстой.');
    return;
  }
  if (password !== document.getElementById('password2').value) {
    showMessage(msg, 'Нууц үг таарахгүй байна.');
    return;
  }
  const btn = document.getElementById('save-btn');
  btn.disabled = true;
  try {
    const data = await api('/api/auth/reset-password', 'POST', { email, code, password });
    forms.password.querySelectorAll('input, button').forEach((el) => { el.disabled = true; });
    document.querySelectorAll('#steps li').forEach((li) => li.classList.add('done'));
    showMessage(msg, data.message + ' Нэвтрэх хуудас руу шилжиж байна...', 'success');
    Auth.logout(); // хуучин нэвтрэлт байвал гаргана
    setTimeout(() => { location.href = '/login.html'; }, 2500);
  } catch (err) {
    showMessage(msg, err.message);
    btn.disabled = false;
    // Код хүчингүй болсон (хугацаа дууссан г.м.) бол код оруулах алхам руу буцаана
    if (err.data && err.data.field === 'code') {
      showStep('code');
      showMessage(msg, err.message);
    }
  }
});
