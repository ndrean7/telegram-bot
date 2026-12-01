// Kunci privat bot: kalau ALLOWED_USER_ID diisi, hanya update dari
// user Telegram itu yang diproses. Orang lain diabaikan diam-diam
// (tanpa balasan, tanpa makan kuota AI).
// Kalau ALLOWED_USER_ID kosong, kunci mati — perilaku lama (publik).

// Ambil id pengirim dari sebuah update Telegram (pesan atau callback query).
export function senderIdOf(update) {
  return update?.message?.from?.id ?? update?.callback_query?.from?.id ?? null;
}

// true kalau update boleh diproses.
export function isAllowedUpdate(update, allowedUserId) {
  if (!allowedUserId) return true;
  const sender = senderIdOf(update);
  if (typeof sender !== 'number') return false;
  return sender === allowedUserId;
}
