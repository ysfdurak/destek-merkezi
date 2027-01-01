// Tarayıcının fetch'i ağ hatasında ham iletiyle düşer ("Failed to fetch"). Ağın giriş sayfası ya da araya giren vekil de 200 ile
// HTML döndürebilir; o istek tamamlanmış sayılmaz: çıkışta oturum açıkken "çıkıldı" görünürdü (1 Ocak 2027).
export const agKoru = asil => async (...istek) => {
  const yanit = await asil(...istek).catch(cause => { throw new Error('Sunucuya ulaşılamadı. Bağlantını denetle, yeniden dene.', { cause }); });
  if (yanit.ok && /^text\/html/.test(yanit.headers.get('content-type') ?? '')) throw new Error('Sunucudan beklenmeyen bir yanıt geldi. Ağ girişi gerekiyor olabilir; bağlantını denetle, yeniden dene.');
  return yanit;
};
