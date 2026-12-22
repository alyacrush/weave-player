const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const common=fs.readFileSync('addon/common.js','utf8');
const code=common.slice(0,common.indexOf('if (!NodeList.prototype'))+common.slice(common.indexOf('const м_Настройки ='))+';this.settings=м_Настройки;';
function profile(initial) {
 const data=structuredClone(initial);let clears=0;
 const context=vm.createContext({document:{currentScript:{}},window:{addEventListener:()=>{}},
  setTimeout:()=>1,clearTimeout:()=>{},console,ДобавитьОбработчикИсключений:fn=>fn,этоМобильноеУстройство:()=>false,
  Проверить:valid=>{if(!valid)throw new Error('Invalid setting')},ЭтоОбъект:value=>!!value&&typeof value==='object',
  Текст:key=>key,м_Журнал:new Proxy({O:JSON.stringify},{get:(target,key)=>target[key]||(()=>{})}),
  м_События:{ПослатьСобытие:()=>{}},
  chrome:{runtime:{},storage:{local:{get:(key,callback)=>callback(structuredClone(data)),set:(values,callback)=>{Object.assign(data,structuredClone(values));callback()},clear:callback=>{clears++;for(const key of Object.keys(data))delete data[key];callback()}}}}});
 vm.runInContext(code,context);
 return {data,settings:context.settings,clears:()=>clears};
}
(async()=>{
 const history=[{login:'alice',favorite:true,views:7}];
 for(const version of [1,2,undefined,'broken',999]) {
  const p=profile({чВерсияНастроек:version,чГромкость2:77,лПриглушить:true,чРежимПлеера:1,чРазмерИнтерфейса:125,
   сПредустановкаВыбрана_оформление:'J0123',лПредустановкаЗаполнена_оформление:true,сЦветФона:'#263341',чПрозрачность:37,
   autoClaimChannelPoints:true,showFrequentChannels:false,menuLinkFollowing:2,menuLinkCategories:0,
   сПредыдущаяВерсия:'2026.11.21.5',чСлучайноеЧисло:.321,weaveChannelHistory:history,futurePreference:{keep:true}});
  await p.settings.Восстановить();p.settings.СохранитьИзменения();
  assert.equal(p.clears(),0);assert.equal(p.settings.Получить('чГромкость2'),77);assert.equal(p.settings.Получить('чРежимПлеера'),1);
  assert.equal(p.settings.Получить('сЦветФона'),'#263341');assert.equal(p.settings.Получить('чПрозрачность'),37);
  assert.equal(p.settings.Получить('menuLinkFollowing'),2);assert.equal(p.settings.Получить('menuLinkCategories'),0);
  assert.equal(p.settings.Получить('menuLinkAllChannels'),1);assert.equal(p.settings.Получить('menuLinkMyClips'),1);
  assert.equal(p.settings.Получить('frequentChannelColumns'),2);
  assert.deepEqual(p.data.weaveChannelHistory,history);assert.deepEqual(p.data.futurePreference,{keep:true});
  if(version===999)assert.equal(p.data.чВерсияНастроек,999);
  assert.equal(p.settings.Получить('ttvLolPro'),false);
  assert.equal(p.settings.Получить('ttvUseDirectory'),false);
  p.settings.Изменить('ttvUseDirectory',true);
  p.settings.Изменить('ttvLolPro',true);
  p.settings.Изменить('сНазваниеВарианта','480p');
  p.settings.Изменить('frequentChannelColumns',4);
  p.settings.Изменить('menuLinkMyClips',2);p.settings.СохранитьИзменения();
  const reopened=profile(p.data);await reopened.settings.Восстановить();
  assert.equal(reopened.settings.Получить('menuLinkMyClips'),2);
  assert.equal(reopened.settings.Получить('ttvLolPro'),true);
  assert.equal(reopened.settings.Получить('ttvUseDirectory'),true);
  assert.equal(reopened.settings.Получить('сНазваниеВарианта'),'480p');
  assert.equal(reopened.settings.Получить('frequentChannelColumns'),4);
 }
 const fresh=profile({});await fresh.settings.Восстановить();assert.equal(fresh.settings.Получить('menuLinkCategories'),2);assert.equal(fresh.settings.Получить('menuLinkAllChannels'),1);
 assert.equal(fresh.settings.Получить('сНазваниеВарианта'),'CoolCmd');
 const customized=profile({чВерсияНастроек:2,menuLinkAllChannels:2,menuLinkCategories:1});await customized.settings.Восстановить();assert.equal(customized.settings.Получить('menuLinkAllChannels'),2);assert.equal(customized.settings.Получить('menuLinkCategories'),1);
 const damaged=profile({чВерсияНастроек:2,чГромкость2:'wrong type',showFrequentChannels:false,frequentChannelColumns:2.5,menuLinkFollowing:9,weaveChannelHistory:history});
 await damaged.settings.Восстановить();damaged.settings.СохранитьИзменения();
 assert.equal(damaged.settings.Получить('чГромкость2'),50);assert.equal(damaged.settings.Получить('showFrequentChannels'),false);
 assert.equal(damaged.settings.Получить('frequentChannelColumns'),2);assert.equal(damaged.data.frequentChannelColumns,2);
 assert.equal(damaged.settings.Получить('menuLinkFollowing'),1);assert.equal(damaged.clears(),0);assert.deepEqual(damaged.data.weaveChannelHistory,history);
 console.log('PASS: old/current/missing/future schemas, per-setting repair, navigation persistence, theme and unknown-key/history retention');
})().catch(error=>{console.error(error);process.exitCode=1});
