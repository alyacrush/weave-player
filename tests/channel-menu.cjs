'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {firefox}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const source=fs.readFileSync('addon/player.js','utf8');
const menuCode=source.slice(source.indexOf('const м_Меню ='),source.indexOf('const м_ПолноэкранныйРежим ='));
const markup=fs.readFileSync('addon/player.html','utf8').replace(/<script[^>]*>.*?<\/script>/g,'').replace(/<link[^>]+>/g,'');
async function checkCompanionLayout(page) {
 const info = page.locator('#weave-ttv-info');
 const summary = info.locator('summary');
 assert.equal(await info.locator('a').isVisible(),false);
 await page.locator('#weave-ttv').check();
 assert.ok(await page.locator('#weave-ttv-status').isVisible());
 await summary.press('Space');
 assert.ok(await info.locator('a').isVisible());
 const directory = info.locator('#weave-directory');
 assert.ok(await directory.isVisible());
 assert.equal(await directory.isChecked(),false);
 await directory.check();
 assert.equal(await directory.isChecked(),true);
 for (const [width,height,scale] of [[1280,900,100],[501,541,125],[320,240,150]]) {
  await page.setViewportSize({width,height});
  const layout = await info.evaluate((node,percent) => {
   document.documentElement.style.fontSize = percent + '%';
   const panel = node.closest('.настройки');
   const group = node.parentElement;
   const status = document.getElementById('weave-ttv-status');
   node.hidden = true;
   const baseline = panel.offsetWidth;
   node.hidden = false;
   node.open = false;
   const closed = panel.offsetWidth;
   node.open = true;
   const opened = panel.offsetWidth;
   const overflow = Math.max(node.scrollWidth-node.clientWidth, group.scrollWidth-group.clientWidth);
   const statusFits = status.getBoundingClientRect().right <= panel.getBoundingClientRect().right + 1;
   node.style.contain = 'none';
   const unbounded = panel.offsetWidth;
   node.style.removeProperty('contain');
   return {baseline,closed,opened,overflow,statusFits,unbounded};
  },scale);
  console.log('Settings widths',width,scale,JSON.stringify(layout));
  assert.ok(Math.abs(layout.closed-layout.baseline)<=1 && Math.abs(layout.opened-layout.baseline)<=1);
  assert.ok(layout.overflow<=1 && layout.statusFits);
 }
 await page.setViewportSize({width:1280,height:900});
 await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
 await summary.click();
 assert.equal(await info.locator('a').isVisible(),false);
 await page.locator('#weave-ttv').uncheck();
 assert.equal(await page.locator('#weave-ttv-status').isVisible(),false);
}
async function checkSettingsEditor(page) {
 const launch = page.locator('#weave-settings-customize');
 const panel = page.locator('#weave-settings-editor');
 const rows = panel.locator('.weave-navigation-rows');
 const first = panel.locator('[name=menuLinkRecommended]');
 const last = panel.locator('[name=menuLinkCopyChannel][value="0"]');
 await page.evaluate(() => {
  Узел('главноеменю').classList.remove('окнооткрыто');
  for (const fn of Test.events['окно-закрыто-главноеменю']) fn();
  Узел('настройки').classList.add('окнооткрыто');
  for (const fn of Test.events['окно-открыто-настройки']) fn();
 });
 await page.locator('label[for=группадопфункции]').click();
 await checkCompanionLayout(page);
 await launch.press('Enter');
 assert.equal(await panel.isVisible(), true);
 assert.equal(await panel.getByRole('radiogroup').count(), 9);
 assert.equal(await panel.getByRole('radio', {checked: true}).count(), 9);
 assert.ok(await panel.locator('[name=menuLinkAllChannels][value="0"]').isChecked());
 assert.equal(await page.evaluate(() => Test.globalEnter), 0);
 await first.first().press('ArrowRight');
 assert.ok(await first.nth(1).isChecked());
 assert.equal(await page.evaluate(() => Test.settings.menuLinkRecommended), 1);
 for (const [width, height, scale] of [[501, 541, 125], [400, 320, 100], [320, 240, 150]]) {
  await page.setViewportSize({width, height});
  await page.evaluate(percent => {
   document.documentElement.style.fontSize = percent + '%';
   Узел('проигрыватель').classList.toggle('ужатьнастройки', innerHeight * 100 / percent <= 412);
  }, scale);
  const layout = await panel.evaluate(editor => {
   const rect = editor.getBoundingClientRect();
   const list = editor.querySelector('.weave-navigation-rows');
   return {
    inside: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
    overflow: [...editor.querySelectorAll('div, span, label')].some(node => node.scrollWidth > node.clientWidth + 1),
    height: list.clientHeight,
    content: list.scrollHeight
   };
  });
  assert.ok(layout.inside && !layout.overflow && layout.height > 0, JSON.stringify(layout));
  if (width === 501) assert.ok(layout.content <= layout.height + 1, JSON.stringify(layout));
  await rows.evaluate(list => { list.scrollTop = list.scrollHeight; });
  assert.ok(await last.evaluate(input => {
   const rect = input.getBoundingClientRect();
   return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === input;
  }), 'last row must be reachable');
  assert.ok(await panel.locator('#weave-settings-back').isVisible());
 }
 await last.check();
 await last.press('Escape');
 assert.ok(await launch.evaluate(button => document.activeElement === button));
 await launch.click();
 assert.ok(await last.isChecked());
 await panel.locator('#weave-settings-back').click();
 assert.ok(await launch.isVisible());
 await page.evaluate(() => {
  Узел('настройки').classList.remove('окнооткрыто');
  document.documentElement.style.removeProperty('font-size');
  Узел('проигрыватель').classList.remove('ужатьнастройки');
 });
 await page.setViewportSize({width:1280, height:900});
 await page.evaluate(() => м_Окно.открыть());
 await page.locator('#weave-twitch-menu').click();
 await page.locator('#weave-customize-menu').click();
 assert.ok(await page.locator('#weave-popup-navigation-settings [name=menuLinkCopyChannel][value="0"]').isChecked());
}

(async()=>{
 const browser=await firefox.launch();
 try {
 for (const locale of ['en', 'ru']) {
  const messages=JSON.parse(fs.readFileSync(`addon/_locales/${locale}/messages.json`,'utf8'));
  const context=await browser.newContext();
  await context.route('**/*',route=>route.fulfill({contentType:'text/html',body:markup}));
  const page=await context.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('https://weave.test/player.html?channel=alice');
  await page.addStyleTag({content:fs.readFileSync('addon/common.css','utf8')+'\n'+fs.readFileSync('addon/player.css','utf8')});
  await page.evaluate(catalog=>{
   window.Test={records:Array.from({length:30},(_,i)=>({login:i===0?'alice':'channel'+i,name:i===0?'Alice':'Channel '+i,views:30-i,favorite:false,avatar:''})),settings:{showFrequentChannels:true,frequentChannelColumns:2},events:{},requests:[],repositions:0,statusRequests:0};
   window.chrome={runtime:{getURL:path=>'https://weave.test/'+path,sendMessage:(message,reply)=>{
    Test.requests.push(message);
    if(message.type==='weave-channel-status'){Test.statusRequests++;setTimeout(()=>reply({statuses:Object.fromEntries(message.logins.map((login,i)=>[login,{state:i%2?'offline':'live',expiresAt:Date.now()+180000}]))}),20);return;}
    let row=Test.records.find(row=>row.login===message.login);
    if(message.action==='view') row.views++;
    if(message.action==='favorite') {row.favorite=message.favorite;if(message.name)row.name=message.name;Test.records.sort((a,b)=>Number(b.favorite)-Number(a.favorite)||b.views-a.views)}
    setTimeout(()=>reply({records:structuredClone(Test.records)}),0);
   }},storage:{onChanged:{addListener:()=>{}}}};
   window.Узел=id=>document.getElementById(id);
   window.м_События={ДобавитьОбработчик:(name,fn)=>(Test.events[name]||=[]).push(fn)};
   window.м_Окно={открыть:()=>{document.getElementById('главноеменю').classList.add('окнооткрыто');for(const fn of Test.events['окно-открыто-главноеменю']||[])fn()},переключить:()=>{},закрыть:()=>{}};
   Test.catalog=catalog;window.testText=(key,value)=>Test.catalog[key]?.message.replace('$1',value)||key;
   document.body.hidden=false;document.body.dataset['состояние']='6';
   for(const [key,value] of Object.entries({'--сЦветФона':'24,24,27','--сЦветГрадиента':'255,255,255','--сЦветКнопок':'235,235,235','--сЦветЗаголовка':'210,210,210','--сЦветВыделения':'100,230,190','--чНепрозрачностьОкна':'.65'}))document.documentElement.style.setProperty(key,value);
   document.getElementById('weave-channel-list').setAttribute('aria-label','Frequent channels');
   for(const node of document.querySelectorAll('[data-i18n]')) {const key=node.getAttribute('data-i18n').split('^')[0];if(key&&catalog[key])node.textContent=catalog[key].message}
  },messages);
  await page.addScriptTag({content:menuCode});
  await page.addScriptTag({content:fs.readFileSync('addon/channel-menu.js','utf8')});
  await page.addScriptTag({content:fs.readFileSync('addon/menu-navigation.js','utf8')});
  await page.evaluate(()=>{
   for(const [,key,,value] of WeaveMenuNavigation.links)Test.settings[key]=value;
   WeaveMenuNavigation.start({settings:{Получить:key=>Test.settings[key],Изменить:(key,value)=>Test.settings[key]=value},events:м_События,text:testText,reposition:()=>м_Меню.расположитьМеню()});
  });
  await page.evaluate(()=>WeaveChannelMenu.start({settings:{Получить:key=>Test.settings[key],Изменить:(key,value)=>Test.settings[key]=value},events:м_События,text:testText,reposition:()=>{Test.repositions++;м_Меню.расположитьМеню()}}));
  await page.evaluate(()=>document.getElementById('глаз').dispatchEvent(new Event('playing')));
  await page.evaluate(()=>document.getElementById('глаз').dispatchEvent(new Event('playing')));
  await page.waitForFunction(()=>Test.requests.some(r=>r.action==='view'));
  assert.equal(await page.evaluate(()=>Test.requests.filter(r=>r.action==='view').length),1);
  assert.equal(await page.evaluate(()=>Test.statusRequests),0,'closed menu must not check status');
  for(const size of [{width:1280,height:900},{width:700,height:500},{width:400,height:320},{width:320,height:320}]) {
   await page.setViewportSize(size);
   await page.evaluate(()=>document.body.classList.toggle('ужатьглавноеменю',innerHeight<700));
   await page.evaluate(()=>document.getElementById('глаз').dispatchEvent(new MouseEvent('contextmenu',{button:2,clientX:innerWidth-12,clientY:innerHeight-12,cancelable:true})));
   await page.waitForTimeout(100);
   const result=await page.evaluate(()=>{
    const menu=document.getElementById('главноеменю'),rail=document.getElementById('weave-channel-rail'),rect=menu.getBoundingClientRect(),rows=[...document.querySelectorAll('.weave-channel-row')];
    const main=document.getElementById('weave-menu-main'),actions=[...main.querySelectorAll('.меню-пункт')];
    const rem=parseFloat(getComputedStyle(document.documentElement).fontSize);
    const rowSize=rem*parseFloat(getComputedStyle(rail).getPropertyValue('--weave-channel-row-size'));
    const placements=rows.map(node=>{const {left,top,right,bottom}=node.getBoundingClientRect();return {left,top,right,bottom}});
    return {iconCounts:actions.map(node=>node.querySelectorAll('.меню-значок').length),labelCounts:actions.map(node=>node.querySelectorAll('.меню-текст').length),heights:actions.map(node=>node.getBoundingClientRect().height),labels:actions.map(node=>{const rect=node.querySelector('.меню-текст').getBoundingClientRect();const row=node.getBoundingClientRect();return {top:rect.top,bottom:rect.bottom,rowTop:row.top,rowBottom:row.bottom}}),help:document.querySelector('#открытьсправку .меню-клавиши').getBoundingClientRect().toJSON(),scrollWidth:menu.scrollWidth,clientWidth:menu.clientWidth,fonts:[...document.querySelectorAll('#weave-channel-clips,#weave-pin-channel,#адресзаписи')].map(node=>getComputedStyle(node).font),left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,width:innerWidth,height:innerHeight,placements,maxRows:Math.floor(rail.getBoundingClientRect().height/rowSize),rail:rail.getBoundingClientRect().toJSON()};
   });
   assert.ok(result.scrollWidth<=result.clientWidth+1,JSON.stringify(result));
   assert.equal(result.heights.length,9);assert.ok(result.iconCounts.every(count=>count===1));assert.ok(result.labelCounts.every(count=>count===1));assert.ok(Math.max(...result.heights)-Math.min(...result.heights)<=.5,JSON.stringify({heights:result.heights}));
   for(const label of result.labels)assert.ok(label.top>=label.rowTop&&label.bottom<=label.rowBottom,'text must fit its own row');
   assert.ok(result.help.width>10&&result.help.height<25,'F1 must remain on one line');
   if(size.height>400){assert.ok(result.bottom-result.top<=336,'menu should be about 12% smaller');assert.ok(Math.abs(result.right-result.left-366)<1,'two columns should add one avatar track to the original width');}
   assert.equal(new Set(result.fonts).size,1,'menu actions must share the same font');
   const columns=size.width===320?1:2;
   assert.ok(result.maxRows>0);assert.equal(result.placements.length,columns*result.maxRows);
   assert.ok(result.left>=-1&&result.top>=-1&&result.right<=result.width+1&&result.bottom<=result.height+1,JSON.stringify(result));
   for(const [index, cell] of result.placements.entries()) {
    assert.ok(cell.bottom<=result.rail.bottom+1&&cell.left>=result.rail.left-1&&cell.right<=result.rail.right+1);
    if(index%result.maxRows)assert.ok(cell.top>result.placements[index-1].top&&cell.left===result.placements[index-1].left);
    else if(index)assert.ok(cell.left<result.placements[index-1].left&&cell.top===result.placements[0].top);
   }
   assert.ok(result.rail.right-result.placements[0].right<4,'first column must be adjacent to the text');
  }
  await page.setViewportSize({width:1280,height:900});
  await page.evaluate(()=>document.body.classList.remove('ужатьглавноеменю'));
  await page.evaluate(()=>document.getElementById('глаз').dispatchEvent(new MouseEvent('contextmenu',{button:2,clientX:300,clientY:100,cancelable:true})));
  await page.waitForTimeout(100);
  await page.waitForFunction(()=>document.querySelector('.weave-channel-status[data-state=live]'));
  assert.ok(await page.locator('.weave-channel-status[data-state=offline]').count());
  for (const columns of [1, 4]) {
   await page.evaluate(columns=>{
    const select=document.getElementById('weave-channel-columns');
    select.value=String(columns);select.dispatchEvent(new Event('change'));
   }, columns);
   assert.equal(await page.evaluate(()=>Test.settings.frequentChannelColumns),columns);
   const grid=await page.locator('#weave-channel-list').evaluate(list=>{
    const cells=[...list.children].map(node=>node.getBoundingClientRect());
    const menu=list.closest('#главноеменю');
    return {columns:new Set(cells.map(cell=>cell.left)).size,textLeft:menu.querySelector('.weave-menu-items').getBoundingClientRect().left,firstLeft:cells[0].left,lastLeft:cells.at(-1).left};
   });
   assert.equal(grid.columns,columns);
   if(columns===1)await page.evaluate(left=>{Test.textLeft=left},grid.textLeft);
   else {
    assert.ok(grid.lastLeft<grid.firstLeft);
    assert.ok(Math.abs(grid.textLeft-await page.evaluate(()=>Test.textLeft))<1,'extra avatar columns expand to the left of the command column');
   }
  }
  await page.waitForFunction(()=>!document.querySelector('.weave-channel-status[data-state=unknown]'));
  const statusBefore=await page.evaluate(()=>Test.statusRequests);
  for(let i=0;i<3;i++) {
   await page.evaluate(()=>Test.events['окно-закрыто-главноеменю'].forEach(fn=>fn()));
   await page.evaluate(()=>document.getElementById('глаз').dispatchEvent(new MouseEvent('contextmenu',{button:2,clientX:300,clientY:100,cancelable:true})));
  }
  await page.waitForTimeout(50);assert.equal(await page.evaluate(()=>Test.statusRequests),statusBefore,'warm opens must reuse status cache');
  assert.equal(await page.locator('[data-weave-navigation=categories]').isVisible(),true);
  assert.equal(await page.locator('#weave-all-channels').isVisible(),false);
  assert.equal(await page.locator('#weave-all-channels').getAttribute('href'),'https://www.twitch.tv/directory/all');
  await page.evaluate(()=>{Test.globalEnter=0;document.addEventListener('keydown',event=>{if(event.key==='Enter')Test.globalEnter++})});
  await page.locator('#weave-twitch-menu').press('Enter');
  assert.equal(await page.evaluate(()=>Test.globalEnter),0);
  assert.equal(await page.locator('#weave-menu-twitch').isVisible(),true);
  assert.equal(await page.locator('#weave-twitch-menu').getAttribute('aria-expanded'),'true');
  await page.locator('#weave-back-twitch').press('Escape');
  assert.equal(await page.locator('#weave-menu-main').isVisible(),true);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'weave-twitch-menu');
  await page.locator('#weave-about-menu').press('ArrowRight');
  assert.equal(await page.locator('#открытьновости2').isVisible(),true);
  await page.locator('#weave-back-about').click();
  // The root menu must use exactly the original themed window surface, including opacity.
  for(const color of ['24,24,27','80,25,45']) {
   const theme=await page.evaluate(color=>{
    document.documentElement.style.setProperty('--сЦветФона',color);
    const reference=document.createElement('div');reference.className='окно';document.getElementById('проигрыватель').append(reference);
    const menu=getComputedStyle(document.getElementById('главноеменю')),original=getComputedStyle(reference);
    const result={menu:menu.background,original:original.background};reference.remove();return result;
   },color);
   assert.equal(theme.menu,theme.original);assert.ok(theme.menu.includes('0.65'));
  }
  // Every secondary item, including copy actions, can be moved to the main menu.
  await page.locator('#weave-twitch-menu').click();
  await page.locator('#weave-customize-menu').click();
  for(const id of await page.evaluate(()=>WeaveMenuNavigation.links.map(([id])=>id))) {
   await page.locator(`[aria-labelledby="weave-placement-${id}"] input[value="2"]`).check();
   assert.equal(await page.locator('#weave-main-links [data-weave-navigation="'+id+'"]').count(),1);
  }
  await page.locator('input[name=menuLinkAllChannels][value="0"]').check();
  assert.equal(await page.locator('[data-weave-navigation="allChannels"]').isVisible(),false);
  assert.equal(await page.evaluate(() => Test.settings.menuLinkAllChannels), 0);
  await page.locator('#weave-back-customize').press('Escape');
  assert.equal(await page.locator('#weave-menu-twitch').isVisible(),true);
  await page.locator('#weave-back-twitch').click();
  assert.equal(await page.locator('#weave-main-links [data-weave-navigation="following"]').isVisible(),true);
  assert.equal(await page.locator('#weave-main-links [data-weave-navigation="copyStream"]').isVisible(),true);
  // Metadata for the playing channel must not overwrite another channel when pinning it.
  await page.evaluate(()=>Test.events['twitch-полученыметаданныеканала'].forEach(fn=>fn({сИмя:'Alice updated'})));
  await page.waitForTimeout(50);
  const other=page.locator('.weave-channel-star').nth(1);
  await other.click();await page.waitForFunction(()=>Test.records[0].favorite);
  assert.equal(await page.evaluate(()=>Test.records[0].name),'Channel 1');
  assert.equal(await page.locator('.weave-channel-star').first().getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#weave-channel-clips').getAttribute('href'),'https://www.twitch.tv/alice/clips?weave=0');
  assert.equal(await page.locator('#weave-channel-clips').getAttribute('target'),'_blank');
  const favourite = page.locator('.weave-channel-link').first();
  assert.equal(await favourite.getAttribute('href'),'https://weave.test/player.html?channel=channel1');
  await page.evaluate(()=>{
   Test.settings.ttvLolPro = true;
   Test.settings.чРежимПлеера = 2;
   Test.events['окно-открыто-главноеменю'].forEach(fn=>fn());
  });
  assert.equal(await favourite.getAttribute('href'),'https://weave.test/player.html?channel=channel1');
  assert.equal(await favourite.getAttribute('target'),'_top');
  await page.evaluate(()=>{const toggle=document.getElementById('weave-show-channels');toggle.checked=false;toggle.dispatchEvent(new Event('change'))});
  assert.equal(await page.locator('#weave-channel-rail').isVisible(),false);
  assert.equal(await page.locator('#weave-channel-columns').isDisabled(),true);
  assert.equal(await page.evaluate(()=>Test.records.length),30);
  await checkSettingsEditor(page);
  assert.deepEqual(errors,[]);
  assert.ok(await page.evaluate(()=>Test.repositions)<100,'ResizeObserver must settle');
  await context.close();
  console.log('PASS: compact menu, theme, avatars and shared settings editor in ' + locale);
 }
 } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
