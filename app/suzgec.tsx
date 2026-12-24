// Süzgeç kutusu: geniş ekranda alanlar hep açıktır; telefonda "Süz" düğmesinin arkasında durur (DST-09). Süzgeçler telefonda ilk
// ekranın tamamını kaplıyor, sayılar ve kayıtlar altta kalıyordu. Seçili süzgeç sayısı ve özet kapalıyken de görünür.
import React, { useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';

export default function Suzgec({ sayi = 0, ozet, yan, ust, className = '', children }: any) {
  const [acik, setAcik] = useState(false);
  return <>
    {ust}
    <div className="suz-bar">
      <button type="button" className="button" aria-expanded={acik} onClick={() => setAcik(!acik)}><SlidersHorizontal size={16} />{sayi > 0 ? `Süz (${sayi})` : 'Süz'}<ChevronDown size={15} className={acik ? 'suz-acik' : ''} /></button>
      {ozet && <span>{ozet}</span>}{yan}
    </div>
    <div className={'suz-ic ' + className + (acik ? ' acik' : '')}>{children}</div>
  </>;
}
