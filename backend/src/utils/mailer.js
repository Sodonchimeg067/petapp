// Имэйл илгээх хэрэгсэл.
// MVP хувилбарт жинхэнэ имэйл илгээхгүй, консол руу хэвлэнэ.
// Дараа нь nodemailer + SMTP-ээр солиход зөвхөн энэ файлыг өөрчилнө.
async function sendEmail(to, subject, text) {
  console.log('\n========== ИМЭЙЛ ==========');
  console.log('Хэнд:  ', to);
  console.log('Гарчиг:', subject);
  console.log(text);
  console.log('===========================\n');
}

module.exports = { sendEmail };
