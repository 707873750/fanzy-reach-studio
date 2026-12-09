// Isolated UI fixtures: no real accounts, AI requests or publishing.
if (process.type === 'renderer') {
  require('./draft-workflow-desktop.cjs');
  const f = window.fixture;
  f.images = [{id:'photo',fileName:'sample.jpg',mimeType:'image/jpeg',width:800,height:600}];
  const base = {...f.drafts[0], imageIds:['photo'], title:'', caption:'A photo story', hashtags:[]};
  f.drafts = [
    {...base,id:'pin',platform:'pinterest',boardName:''},
    {...base,id:'x',platform:'x'},
    {...base,id:'facebook',platform:'facebook'},
    {...base,id:'tiktok',platform:'tiktok'},
    {...base,id:'late',platform:'x',status:'local_scheduled',publishAt:new Date(Date.now()-3600000).toISOString(),browserPublish:{state:'needs_attention',message:'已错过计划时间超过 15 分钟，已暂停自动发布。请取消定时后重新安排或立即提交。'}}
  ];
  Object.assign(window.reach, {
    getBrowserSettings:async()=>f.settings || {showBrowser:false,channel:'chrome'},
    saveBrowserSettings:async settings=>{f.settings=settings;return settings;},
    getPlatformDefaults:async()=>Object.fromEntries(['x','instagram','pinterest','tiktok','facebook','bluesky'].map(p=>[p,{imagesPerDraft:1,hashtags:[],boardName:'',title:'',scheduleDelayMinutes:0}])),
    getContentStyles:async()=>[{name:'My style',language:'English',tone:'Natural',audience:'Artists',brand:'Studio',forbidden:''}],
    saveContentStyles:async value=>{f.styles=value;}, updateAssetMeta:async()=>{}, planDrafts:async()=>{},
    updateDraft:async(id,patch)=>{const draft=f.drafts.find(d=>d.id===id);Object.assign(draft,patch);if(patch.publishAt===null&&draft.status==='local_scheduled'){draft.status='draft';draft.browserPublish=undefined;}return structuredClone(draft);},
    publishDrafts:async ids=>{f.submitted=ids;for(const id of ids){const d=f.drafts.find(d=>d.id===id);if(id==='x'){d.status='published';d.browserPublish={state:'succeeded',message:'发布成功'};}else if(id==='facebook')d.browserPublish={state:'uncertain',message:'已提交，结果待确认'};else d.browserPublish={state:'needs_attention',notAttempted:true,message:'本次发布已停止，此任务尚未提交，可重新选择发布。'};}return structuredClone(f.drafts.filter(d=>ids.includes(d.id)));},
    openPlatformBrowser:async(platform,viewOnly,id)=>{f.browser={platform,viewOnly,id};},closePlatformBrowser:async()=>{f.closed=true;}
  });
} else {
  const {app,BrowserWindow}=require('electron');
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
  app.disableHardwareAcceleration();app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'fanzy-polish-')));
  app.whenReady().then(async()=>{
    const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{preload:__filename,sandbox:false,contextIsolation:false}});
    const run=code=>win.webContents.executeJavaScript(code,true);
    const wait=async code=>{for(let i=0;i<120;i++){if(await run(code))return;await new Promise(r=>setTimeout(r,30));}throw Error('Timeout: '+code);};
    const click=text=>run(`Array.from(document.querySelectorAll('button')).find(b=>b.getClientRects().length && b.textContent.includes(${JSON.stringify(text)})).click()`);
    const change=(selector,value)=>run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const capture=async name=>{win.showInactive();await new Promise(r=>setTimeout(r,200));fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync(`artifacts/${name}.png`,(await win.webContents.capturePage()).toPNG());win.hide();};
    try {
      await win.loadFile(path.resolve('out/renderer/index.html'));await wait(`!!document.querySelector('.image-card')`);
      assert.equal(await run(`document.querySelectorAll('.platform-copy-tabs [aria-selected=true]').length`),1);
      await run(`document.querySelector('#copy-tab-x').click()`);
      assert.equal(await run(`document.querySelector('#copy-panel-x').hidden`),false);
      assert.equal(await run(`document.querySelector('#copy-panel-instagram').hidden`),true);
      await click('内容工作台');await wait(`!!document.querySelector('#studio-panel-calendar')`);
      assert.equal(await run(`document.querySelector('#studio-panel-style').hidden`),true);
      await run(`document.querySelector('#studio-tab-style').click()`);await wait(`!document.querySelector('#studio-panel-style').hidden`);
      await run(`document.querySelector('#studio-tab-style').focus();document.querySelector('#studio-tab-style').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));`);
      assert.equal(await run(`document.querySelector('#studio-panel-assets').hidden`),false);
      await run(`document.querySelector('#studio-tab-style').click()`);
      await change('.style-fields input','Unsaved style');
      await run(`document.querySelector('#studio-tab-assets').click();document.querySelector('#studio-tab-style').click()`);
      assert.equal(await run(`document.querySelector('.style-fields input').value`),'Unsaved style');
      assert.equal(await run(`getComputedStyle(document.querySelector('.style-fields input')).backgroundColor`),'rgb(19, 20, 29)');
      await capture('workflow-style');
      await click('发布队列');await wait(`document.querySelectorAll('.draft-row').length===4`);
      await click('选择可发布草稿');await wait(`document.querySelectorAll('.publish-checks .check-row').length===4`);
      assert.equal(await run(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('提交选中的')).disabled`),true);
      assert.ok(await run(`document.querySelector('.publish-checks').textContent.includes('请填写 Pinterest 图板名称')`));
      await run(`document.querySelector('.draft-select-row input').click()`);
      await wait(`document.querySelectorAll('.publish-checks .check-row').length===3`);
      await capture('workflow-checks');
      await click('提交选中的');await wait(`!!document.querySelector('.publish-results') && window.fixture.submitted?.length===3`);
      const totals=await run(`document.querySelector('.result-totals').textContent`);
      assert.ok(totals.includes('已发布')&&totals.includes('待核对')&&totals.includes('未执行'));
      await run(`Array.from(document.querySelectorAll('.publish-results .check-row')).find(r=>r.textContent.includes('facebook')).querySelector('button').click()`);
      await wait(`document.querySelector('.draft-detail h2')?.textContent==='Facebook'`);
      await click('打开平台核对');await wait(`window.fixture.browser?.viewOnly===true && !document.querySelector('.busy-bar')`);
      await click('重新登录');await wait(`window.fixture.browser?.viewOnly===false && !document.querySelector('.busy-bar')`);
      await click('完成登录 / 关闭窗口');await wait(`window.fixture.closed && !document.querySelector('.busy-bar')`);
      assert.equal(await run(`window.fixture.drafts.find(d=>d.id==='facebook').browserPublish.state`),'uncertain');
      await capture('workflow-results');
      await click('本地定时任务');await wait(`!!document.querySelector('.schedule-held')`);
      await click('取消定时并保留草稿');await wait(`document.querySelector('h1').textContent==='发布队列' && !document.querySelector('.busy-bar')`);
      assert.equal(await run(`window.fixture.drafts.find(d=>d.id==='late').publishAt`),null);
      assert.equal(await run(`window.fixture.submitted.length`),3,'reviewing late task must not publish it');
      await click('设置与账号');await wait(`!!document.querySelector('#missed-schedule-policy')`);
      assert.equal(await run(`document.querySelector('#missed-schedule-policy').value`),'ask');
      await run(`const select=document.querySelector('#missed-schedule-policy');select.value='catch_up';select.dispatchEvent(new Event('change',{bubbles:true}));`);
      await wait(`window.fixture.settings?.missedSchedulePolicy==='catch_up' && !document.querySelector('.busy-bar')`);
      assert.equal(await run(`document.querySelector('#missed-schedule-policy').value`),'catch_up');
      console.log('PASS: tabs preserve edits, dark fields, preflight blocks incomplete drafts, mixed batch results, account recovery and missed-task review without submission');
      win.destroy();app.exit(0);
    } catch(error){console.error(error);win.destroy();app.exit(1);}
  });
}
