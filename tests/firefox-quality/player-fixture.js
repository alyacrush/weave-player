'use strict';
const ctl=browser.runtime.connect({name:'quality-test'});
const video=document.querySelector('video');
const settings={ttvLolPro:true,сНазваниеВарианта:'CoolCmd',чБитрейтВарианта:1e9,чРазмерБуфера:2};
let finished=false, started=false, startQuality=0, selected=0, status='', frames0;
function send(e){ctl.postMessage({error:String(e).slice(0,170)});}
function frames(){const q=video.getVideoPlaybackQuality();return [q.totalVideoFrames,q.droppedVideoFrames];}
const wallClock=Date.now;
let renewals=0, resets=0, appended=0;
function report(){
 if(renew){
  // Advance only the player clock after the first helper has retired.
  if(++renewals===1){
   setTimeout(()=>{Date.now=()=>wallClock()+1145000;},6100);
   return;
  }
  Date.now=wallClock;
  if(resets || appended!==1) return send(new Error('resets='+resets+', added='+appended));
 }
 if(!finished){
  finished=true;
  ctl.postMessage({done:Date.now(),ms:Date.now()-startQuality,status,selected,frames:frames(),frames0});
 }
}
const field={set textContent(value){status=value;}};
const noop=()=>{};
const СОСТОЯНИЕ_ОСТАНОВКА=0,СОСТОЯНИЕ_НАЧАЛО_ТРАНСЛЯЦИИ=1,СОСТОЯНИЕ_СМЕНА_ВАРИАНТА=9,
 СОСТОЯНИЕ_ЗАВЕРШЕНИЕ_ТРАНСЛЯЦИИ=3,ОБРАБОТКА_ЗАГРУЖЕН=2,ОБРАБОТКА_ЖДЕТ_ЗАГРУЗКИ=0,
 МАКС_ЗНАЧЕНИЕ_НАСТРОЙКИ=1e9,ЗАГРУЖАТЬ_СПИСОК_ВАРИАНТОВ_НЕ_ДОЛЬШЕ=1,ЗАГРУЖАТЬ_СПИСОК_СЕГМЕНТОВ_НЕ_ДОЛЬШЕ=1;
let г_чТочноеВремя=0;
const Узел=()=>field,Текст=x=>x,ЭтоЧисло=x=>typeof x==="number",Проверить=v=>{if(!v)throw Error('playlist assertion')};
const Ждать=(_,ms)=>ms===-Infinity?Promise.resolve():new Promise(resolve=>{
 if(renew)setTimeout(resolve,500);
});
const ДобавитьОбработчикИсключений=fn=>fn,м_Журнал=new Proxy({},{get:()=>noop});
const м_Статистика={РазобранСписокСегментов:noop,ДобавленыСегментыВОчередь:noop};
const м_События={ПослатьСобытие:(_, [variants,active])=>{
 if(active)selected=active.height;
}};
const г_моОчередь={Добавить:item=>{
 if(item.data===СОСТОЯНИЕ_СМЕНА_ВАРИАНТА)resets++;
 if(String(item.data).endsWith('/next.m4s'))appended++;
 return item;
}};
class Сегмент{constructor(stage,data){this.data=data;}}
const ResolveRelativeUrl=(ref,base)=>new URL(ref,base).href;
const м_Настройки={Получить:k=>settings[k],Изменить:(k,v)=>settings[k]=v};
const м_Twitch={ПолучитьАбсолютныйАдресСпискаВариантов:()=> 'https://usher.ttvnw.net/',сортироватьСписокВариантов:x=>x,этоРекламныйСегмент:()=>false};
const м_Загрузчик={ЗагрузитьСледующийСегмент:noop,async Загрузить(_,method,url){
 return url==='https://usher.ttvnw.net/'?direct:media;
}};
const previewFetch=async (url,options)=>{
 if(!url.startsWith('https://abc.playlist.live-video.net/v1/playlist/'))throw Error('unexpected fixture URL');
 return globalThis.fetch(originURL+'/preview',options);
};
ctl.onMessage.addListener(command=>{
 if(command==='go'&&!started){
  frames0=frames();startQuality=Date.now();started=true;
  м_Список.onPlaying();
 }else if(command==='after')ctl.postMessage({after:true,frames:frames()});
});
video.addEventListener('playing',()=>ctl.postMessage({ready:Date.now()}),{once:true});
video.addEventListener('error',()=>send('video '+video.error?.message));
video.muted=true;
window.addEventListener('unhandledrejection',e=>send(e.reason));
window.addEventListener('error',e=>send(e.message));
window.addEventListener('load',()=>{
 м_Список.Запустить();
 video.src='video.webm';
 video.play().catch(send);
});
