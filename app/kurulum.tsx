// Ayarlar → "Kurulum ve sürüm": kurum kurulumunda yöneticiye görünür (server/kurulum.mjs).
// Bildirim yalnız yönetici "Gönder" derse gider; sürüm kontrolü varsayılan kapalıdır.
import React,{useState,useEffect} from 'react';
import {hesapliIstek} from '../lib/hesap.mjs';
import {Send,RefreshCw,ShieldCheck,ArrowUpRight} from 'lucide-react';

export default function KurulumPanel({surum}:{surum:string}){
  const [d,setD]=useState<any>(null),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[f,setF]=useState({kurum:'',iletisim:'',not:''});
  async function istek(govde?:any){setBusy(true);setErr('');try{const {r}=await hesapliIstek('/api/kurulum',govde?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(govde)}:{});const v:any=await r.json();if(!r.ok)throw new Error(v.error);setD(v)}catch(e:any){setErr(e.message)}finally{setBusy(false)}}
  useEffect(()=>{istek()},[]);
  if(!d)return err?<section className="panel"><p className="footnote">{err}</p></section>:null;
  const sk=d.surumKontrol,b=d.bildirim,s=sk.sonuc;
  const posta='mailto:iletisim@ysfdurak.com?subject='+encodeURIComponent('Destek Merkezi kurulum bildirimi')+'&body='+encodeURIComponent('Kurum: \nSürüm: '+surum+'\n');
  return <section className="panel"><div className="panel-head"><div><h2>Kurulum ve sürüm</h2><p>Kurulu sürüm: {surum}. Bu bölümden dışarıya yalnız sizin onayınızla bilgi gider.</p></div></div>
    {b.acik&&<div className="local-mail-strip"><div><strong>Kurulum bildirimi</strong>
      {b.durum==='gonderildi'?<small>Bildirildi: {b.kurum}. Teşekkürler.</small>:b.durum==='reddedildi'?<small>Bildirmemeyi seçtiniz; bir daha sorulmaz.</small>:<small>Bu uygulamayı kurumunuzda kullandığınızı geliştiriciye bildirmek ister misiniz? Yalnız kurum adı, sürüm ve isterseniz iletişim adresi gider; personel ya da destek kaydı gitmez.</small>}
      </div></div>}
    {b.acik&&b.durum==='sorulmadi'&&<form onSubmit={e=>{e.preventDefault();istek({islem:'bildir',...f})}} style={{padding:'0 24px 20px'}}>
      <div className="settings-numbers">
        <label>Kurum adı<input required minLength={2} maxLength={120} value={f.kurum} onChange={e=>setF({...f,kurum:e.target.value})}/></label>
        <label>İletişim e-postası (isteğe bağlı)<input type="email" maxLength={200} value={f.iletisim} onChange={e=>setF({...f,iletisim:e.target.value})}/></label>
        <label>Not (isteğe bağlı)<input maxLength={1000} value={f.not} onChange={e=>setF({...f,not:e.target.value})}/></label>
      </div>
      <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'flex-end',gap:12,marginTop:12}}><small style={{marginRight:'auto'}}>İnternet yoksa <a href={posta}>e-postayla bildirin</a>.</small><button className="button" type="button" disabled={busy} onClick={()=>istek({islem:'reddet'})}>Bildirmeyeceğim</button><button className="button primary" type="submit" disabled={busy}><Send size={16}/>Gönder</button></div>
    </form>}
    {sk.kullanilabilir&&<div className="local-mail-strip"><div><strong>Yeni sürüm kontrolü</strong>
      <small>{sk.acik?(s?.hata?'Sürüm bilgisine ulaşılamadı.':s?.yeni?(s.guvenlik?'Güvenlik düzeltmesi içeren yeni sürüm var: ':'Yeni sürüm var: ')+s.son:s?.son?'Güncel sürümü kullanıyorsunuz.':'Henüz kontrol edilmedi.'):'Kapalı. Açarsanız günde en çok bir kez yalnız proje adı ve sürüm numarası gönderilir.'}</small>
      {sk.acik&&s?.yeni&&s.adres&&<small><a href={s.adres} target="_blank" rel="noopener noreferrer">Sürüm notları ve paketler <ArrowUpRight size={13}/></a></small>}</div>
      <div style={{display:'flex',alignItems:'center',gap:14}}>{sk.acik&&<button className="button" disabled={busy} onClick={()=>istek({islem:'simdi-kontrol'})}><RefreshCw size={16}/>Şimdi kontrol et</button>}<label className="setting-row" style={{padding:0,borderBottom:0,gap:10,whiteSpace:'nowrap'}}><span style={{display:'flex',alignItems:'center',gap:6}}><ShieldCheck size={15}/><strong>Kontrolü aç</strong></span><input type="checkbox" role="switch" checked={sk.acik} disabled={busy} onChange={e=>istek({islem:'surum-kontrol',acik:e.target.checked})}/></label></div></div>}
    {err&&<p className="footnote">{err}</p>}
  </section>
}
