// Real main/preload/renderer with an isolated profile. All schedules are in 2030;
// this test never opens a platform browser or publishes content.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'fanzy-series-ui-'));
app.setPath('userData',root);app.disableHardwareAcceleration();
fs.mkdirSync(path.join(root,'assets'));fs.mkdirSync(path.join(root,'thumbnails'));
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZl8AAAAASUVORK5CYII=','base64');
const originalPath=path.join(root,'assets','image.png'),thumbnailPath=path.join(root,'thumbnails','image.webp');
fs.writeFileSync(originalPath,pixel);fs.writeFileSync(thumbnailPath,pixel);
const image={id:'photo',fileName:'fixture.png',mimeType:'image/png',width:800,height:600,size:pixel.length,sha256:'fixture',createdAt:new Date().toISOString(),originalPath,thumbnailPath};
const drafts=['alpha','beta'].map(id=>({id,platform:'x',imageIds:['photo'],title:id,caption:'Fixture content',hashtags:[],altText:'',status:'draft',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),scheduledAt:null,publishedUrl:null,preparedFolder:null}));
fs.writeFileSync(path.join(root,'reach-data.json'),JSON.stringify({images:[image],drafts,settings:{}}));
require('../out/main/index.js');
const deadline=setTimeout(()=>{console.error('Series desktop test timed out');app.exit(1);},30000);
(async()=>{
  try {
    let win;
    for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win&&!win.webContents.isLoading()&&await win.webContents.executeJavaScript(`!!window.reach && !!document.querySelector('.nav-item')`).catch(()=>false))break;await new Promise(r=>setTimeout(r,40));}
    assert.ok(win);
    const run=code=>win.webContents.executeJavaScript(code,true);
    const wait=async code=>{for(let i=0;i<150;i++){if(await run(code))return;await new Promise(r=>setTimeout(r,20));}throw Error('Timeout: '+code);};
    const click=text=>run(`Array.from(document.querySelectorAll('button')).find(b=>b.getClientRects().length&&b.textContent.trim()===${JSON.stringify(text)}).click()`);
    const input=(selector,value)=>run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
    await input('.language-select select','zh-CN');
    await click('内容工作台');await click('内容系列');await wait(`!!document.querySelector('.series-panel')`);
    await input('.series-rules input[maxlength]','Weekly cases');
    await click('保存系列规则');await wait(`document.querySelector('.series-status')?.textContent.includes('系列已启用')`);
    await click('选择前 100 条');await input('.series-planner input[type="datetime-local"]','2030-01-07T08:00');
    await click('预览批量排期');await wait(`document.querySelectorAll('.series-preview tbody tr').length===2`);
    assert.ok(await run(`document.querySelector('.series-preview tbody tr').textContent.includes('alpha')`));
    const plan=await run(`window.reach.previewSeriesPlan({seriesId:document.querySelector('.series-rules select').value,draftIds:['alpha','beta'],start:new Date('2030-01-07T08:00').toISOString()})`);
    assert.equal(new Date(plan[0].publishAt).getDay(),1);assert.equal(new Date(plan[0].publishAt).getHours(),9);
    assert.equal(new Date(plan[1].publishAt).getDate()-new Date(plan[0].publishAt).getDate(),7);
    await run(`document.querySelector('.series-panel').scrollIntoView({block:'start'})`);
    fs.mkdirSync('out',{recursive:true});fs.writeFileSync('out/series-preview.png',(await win.webContents.capturePage()).toPNG());
    await click('确认并启用本地定时');await wait(`document.querySelector('[role=status]')?.textContent || document.querySelector('.series-members')`);
    await wait(`!document.querySelector('.series-fieldset').disabled && !document.querySelector('.series-preview')`);
    let saved=await run(`window.reach.listDrafts()`);assert.ok(saved.every(d=>d.status==='local_scheduled'&&d.seriesId));
    const seriesId=saved[0].seriesId;
    await click('暂停系列');await wait(`document.querySelector('.series-status')?.textContent.includes('系列已暂停')`);
    assert.equal((await run(`window.reach.listContentSeries()`))[0].paused,true);
    await run(`Array.from(document.querySelectorAll('.nav-item')).find(b=>b.textContent.includes('本地定时任务')).click()`);
    await wait(`document.querySelectorAll('.local-schedule-row').length===2`);
    await wait(`Array.from(document.querySelectorAll('.local-schedule-row')).every(e=>e.textContent.includes('系列已暂停'))`);
    assert.ok(await run(`document.querySelector('.local-schedule-help').textContent.includes('暂无可自动执行的任务')`));
    await click('内容工作台');await click('内容系列');await wait(`document.querySelector('.series-rules select').options.length===2`);
    await input('.series-rules select',seriesId);await click('恢复系列');await wait(`document.querySelector('.series-status')?.textContent.includes('系列已启用')`);
    await input('.series-slot input[type=time]','10:00');await click('保存系列规则');await wait(`!document.querySelector('.series-fieldset').disabled`);
    saved=await run(`window.reach.listDrafts()`);assert.equal(saved[0].publishAt,plan[0].publishAt,'rule edits never silently move queued tasks');
    await click('选择前 100 条');await input('.series-planner input[type="datetime-local"]','2030-01-07T08:00');await click('预览批量排期');await wait(`!!document.querySelector('.series-preview')`);
    await click('仅保存计划');await wait(`!document.querySelector('.series-preview') && !document.querySelector('.series-fieldset').disabled`);
    saved=await run(`window.reach.listDrafts()`);assert.ok(saved.every(d=>d.status==='draft'&&new Date(d.publishAt).getHours()===10));
    for(const [language,heading] of [['en','Content series & batch scheduling'],['ja','コンテンツシリーズと一括予約'],['ko','콘텐츠 시리즈 및 일괄 예약']]){
      await input('.language-select select',language);await wait(`document.querySelector('.series-panel h2').textContent===${JSON.stringify(heading)}`);
    }
    assert.ok(await run(`document.documentElement.scrollWidth<=innerWidth`));
    win.setSize(1100,900);await new Promise(r=>setTimeout(r,100));
    assert.ok(await run(`document.documentElement.scrollWidth<=innerWidth`),'narrow window stays within the viewport');
    const persisted=JSON.parse(fs.readFileSync(path.join(root,'reach-data.json'),'utf8'));
    assert.equal(persisted.settings.contentSeries[0].slots[0].time,'10:00');assert.ok(persisted.drafts.every(d=>d.seriesId===seriesId));
    console.log('PASS: real series IPC, create, weekly preview, activation, pause, schedule list status, resume, rule edits, reschedule/save-only, persistence and four UI languages');
    clearTimeout(deadline);app.exit(0);
  }catch(error){console.error(error);clearTimeout(deadline);app.exit(1);}
})();
