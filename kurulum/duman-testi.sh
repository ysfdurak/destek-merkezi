#!/usr/bin/env bash
# Docker imajı duman testi (CI'da her PR'da ve sürümde, elle de çalışır): imajı AĞSIZ (--network none), salt okunur
# dosya sistemiyle kurum kipinde başlatır. Sağlık, ortam değişkeninden ilk yönetici, boş başlangıç, kapalı demo ve
# kurulum uçları, güvenlik başlıkları, yedek al/doğrula ve yeniden başlatmada veri kalıcılığı denenir.
# İnternetsiz çalıştığını ve açılışta dışarıya bir şey göndermediğini de kanıtlar (ağ yokken açılış hatasız olmalı).
#   bash kurulum/duman-testi.sh [imaj]     (varsayılan: destek-merkezi:deneme)
set -euo pipefail
IMAJ="${1:-destek-merkezi:deneme}"
AD="destek-duman-$$"
SIFRE="Duman-Testi-Sifresi-2026"
temizle() { docker rm -f "$AD" >/dev/null 2>&1 || true; docker volume rm "$AD" >/dev/null 2>&1 || true; }
trap temizle EXIT
baslat() {
  docker run -d --name "$AD" --network none --read-only --tmpfs /tmp \
    --cap-drop ALL --security-opt no-new-privileges:true --init -v "$AD":/data \
    -e DEMO_MODE=false -e DESTEK_BASE_URL=https://destek.kurum.test \
    -e DESTEK_ILK_YONETICI=bt@kurum.test -e DESTEK_ILK_SIFRE="$SIFRE" \
    -e DESTEK_BILDIRIM_URL=https://olcum.ornek.test/kurulum/v1/bildir "$IMAJ" >/dev/null
}
bekle() {
  for i in $(seq 1 60); do
    durum=$(docker inspect -f '{{.State.Health.Status}}' "$AD" 2>/dev/null || echo yok)
    [ "$durum" = healthy ] && return 0
    [ "$(docker inspect -f '{{.State.Running}}' "$AD")" = true ] || { docker logs "$AD"; echo "Konteyner durdu"; exit 1; }
    sleep 2
  done
  docker logs "$AD"; echo "Sağlıklı duruma geçmedi"; exit 1
}
# İstek yardımcısı konteynerin içinde çalışır (ağ yok; yalnız 127.0.0.1). Host ve Origin ayarlanan adres olmalı.
YARDIMCI='
const http=require("node:http");
const iste=(yol,{govde,cerez}={})=>new Promise((ok,hata)=>{const v=govde===undefined?null:JSON.stringify(govde);
 const r=http.request({host:"127.0.0.1",port:8080,path:yol,method:v?"POST":"GET",headers:{host:"destek.kurum.test",...(cerez?{cookie:cerez}:{}),...(v?{"content-type":"application/json",origin:"https://destek.kurum.test"}:{})}},
 y=>{let t="";y.on("data",c=>t+=c);y.on("end",()=>ok({durum:y.statusCode,baslik:y.headers,json:()=>JSON.parse(t)}))});r.on("error",hata);r.end(v)});
const cerezi=y=>(y.baslik["set-cookie"]||[]).map(c=>c.split(";")[0]).join("; ");
const dur=e=>{console.error(e.message);process.exit(1)};
'
icinde() { docker exec "$AD" node -e "$YARDIMCI $1"; }
temizle
baslat; bekle
echo "✓ ağsız ve salt okunur başladı, sağlık denetimi geçti"
# Boruya bağlanmaz: grep -q eşleşince erken çıkar, docker logs yazamayıp hata verir ve pipefail bunu "bulunamadı" sayar.
GUNLUK=$(docker logs "$AD" 2>&1)
grep -q "İlk yönetici oluşturuldu" <<<"$GUNLUK" || { echo "$GUNLUK"; echo "ilk yönetici günlükte yok"; exit 1; }
icinde "
(async()=>{
  const s=(await iste('/api/startup')).json(); if(s.setup!==false||s.demo) throw Error('kurulum/demo durumu beklenmedik: '+JSON.stringify(s));
  if((await iste('/api/demo',{govde:{}})).durum!==404) throw Error('kurum kipinde demo ucu açık');
  if((await iste('/api/setup',{govde:{name:'x',email:'x@x.test',password:'Herhangi-Bir-Sifre-1'}})).durum!==403) throw Error('tarayıcıdan ilk kurulum açık');
  let g=await iste('/api/login',{govde:{email:'bt@kurum.test',password:'Yanlis-Sifre-1234'}}); if(g.durum!==401) throw Error('yanlış şifre kabul edildi');
  g=await iste('/api/login',{govde:{email:'bt@kurum.test',password:'$SIFRE'}}); if(g.durum!==200) throw Error('ilk şifreyle giriş olmadı '+g.durum);
  if(!/Secure/.test(g.baslik['set-cookie'].join())) throw Error('çerez Secure değil');
  const c=cerezi(g);
  const st=(await iste('/api/state',{cerez:c})).json();
  if(st.state.isDemo||st.state.people.length||st.state.supports.length) throw Error('çalışma alanı boş başlamadı');
  const k=(await iste('/api/kurulum',{cerez:c})).json(); if(k.bildirim.durum!=='sorulmadi'||k.surumKontrol.acik) throw Error('haberleşme varsayılanı yanlış '+JSON.stringify(k));
  const b=await iste('/api/kurulum',{cerez:c,govde:{islem:'bildir',kurum:'Duman Testi'}}); if(b.durum!==502) throw Error('ağ yokken bildirim başarılı göründü '+b.durum);
  const p=await iste('/api/password',{cerez:c,govde:{current:'$SIFRE',next:'Yeni-Sifre-Duman-1'}}); if(p.durum!==200) throw Error('şifre değişmedi '+p.durum);
  const h=(await iste('/')).baslik; if(!/default-src 'self'/.test(h['content-security-policy']||'')||/olcum/.test(h['content-security-policy'])) throw Error('CSP beklenen gibi değil');
  console.log('✓ ilk yönetici, boş başlangıç, kapalı demo ve tarayıcı kurulumu, onaysız bildirim yok, şifre değişimi, CSP');
})().catch(dur)"
docker exec "$AD" node --disable-warning=ExperimentalWarning server/yedek.mjs al
f=$(docker exec "$AD" sh -c 'ls /data/backups/destek-elle-*.sqlite | head -1')
docker exec "$AD" node --disable-warning=ExperimentalWarning server/yedek.mjs dogrula "$f"
echo "✓ yedek alındı ve doğrulandı"
# Yeniden başlatınca veri kalıcı mı: yeni şifre geçerli, ilk şifre geçersiz olmalı (ilk yönetici tekrar kurulmaz).
docker restart "$AD" >/dev/null; bekle
icinde "
(async()=>{
  if((await iste('/api/login',{govde:{email:'bt@kurum.test',password:'$SIFRE'}})).durum!==401) throw Error('ilk şifre yeniden geçerli oldu');
  if((await iste('/api/login',{govde:{email:'bt@kurum.test',password:'Yeni-Sifre-Duman-1'}})).durum!==200) throw Error('yeniden başlatınca veri kayboldu');
  console.log('✓ yeniden başlatmadan sonra veri kalıcı, ilk yönetici tekrar kurulmadı');
})().catch(dur)"
echo "Duman testi geçti: $IMAJ"
