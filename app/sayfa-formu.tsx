// Pencerede değil sayfanın içinde duran form (parametreler, hiyerarşi düzeyleri). Dakikalık yenileme ya da başkasının kaydı
// sayfayı yeniden çizer: dokunulmamış form yeni değeri gösterir, yazılmakta olan form olduğu gibi kalır ve ilk gördüğü sürümü taşır.
import {useEffect,useRef,useState} from 'react';
import {formDurumu} from '../lib/kayit-surumu.mjs';
export function useSayfaFormu(s:any,oku:(s:any)=>any):[any,(v:any)=>void,any]{
 const [f,setF]=useState<any>(()=>oku(s)),gorulen=useRef<any>({state:s,form:true}).current,yazilan=useRef<any>(f);yazilan.current=f;
 useEffect(()=>{if(formDurumu(gorulen,yazilan.current,s,oku)==='yenile')setF(oku(s))},[s]);
 return [f,setF,gorulen];
}
