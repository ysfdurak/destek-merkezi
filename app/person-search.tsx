// Kalabalık bölümde personel arama kutusu (DST-08): destek formu ve toplu girişteki "Kişileri sabitle" ortak kullanır.
import React from 'react';
import { Search } from 'lucide-react';

/** Bu sayıya kadar kişi bir bakışta görülür; fazlasında arama kutusu çıkar. */
export const ARAMA_ESIGI = 8;

export default function PersonSearch({ value, onChange }: any) {
  // Enter, kutunun içinde bulunduğu formu göndermesin
  return <div className="picker-search person-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Personel ara" placeholder="Ad ya da sicil ara…" value={value} onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} /></div>;
}
