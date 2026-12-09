// First-run fixtures only; no real accounts, provider calls or posts.
if (process.type === 'renderer') {
  require('./publishing-polish-desktop.cjs');
  const f=window.fixture;
  f.images=[];f.drafts=[];f.publishCalls=0;
  f.accounts=['x','instagram','pinterest','tiktok','facebook','bluesky'].map(platform=>({id:`default-${platform}`,platform,name:''}));
  Object.assign(window.reach,{
    listAccounts:async()=>structuredClone(f.accounts),
    closePlatformBrowser:async(platform,id)=>{f.accounts.find(a=>a.id===id).sessionSavedAt=new Date().toISOString();},
    importImages:async()=>{f.images=[{id:'photo',fileName:'first.jpg',mimeType:'image/jpeg',width:800,height:600}];return {imported:structuredClone(f.images),duplicates:[],errors:[]};},
    createDrafts:async(ids,platforms,copy)=>{
      f.drafts=[{id:'first',platform:'x',imageIds:ids,title:'',caption:copy.sharedCaption,hashtags:[],altText:'',status:'draft',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),publishedUrl:null,publishAt:null,scheduledAt:null,preparedFolder:null}];return structuredClone(f.drafts);
    },
    publishDrafts:async ids=>{f.publishCalls++;const d=f.drafts[0];d.browserPublish={state:'uncertain',message:'已提交，结果待确认',submittedAt:new Date().toISOString()};return structuredClone(f.drafts);}
  });
} else {
  const {app,BrowserWindow}=require('electron');
  const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  app.disableHardwareAcceleration();app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'fanzy-first-post-')));
  app.whenReady().then(async()=>{
    const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{preload:__filename,sandbox:false,contextIsolation:false}});
    const run=async code=>{try{return await win.webContents.executeJavaScript("eval("+JSON.stringify(code)+")",true);}catch(error){console.error(code);throw error;}};
    const wait=async code=>{for(let i=0;i<100;i++){if(await run(code))return;await new Promise(r=>setTimeout(r,30));}throw Error('Timeout: '+code);};
    const click=text=>run(`Array.from(document.querySelectorAll('button')).find(b=>b.getClientRects().length&&b.textContent.trim()===${JSON.stringify(text)}).click()`);
    const step=id=>run(`document.querySelector('[data-guide-step="${id}"]').click()`);
    const count=async n=>wait(`document.querySelector('.first-publish-guide progress')?.value===${n}`);
    try {
      await win.loadFile(path.resolve('out/renderer/index.html'));await count(0);
      assert.equal(await run(`document.querySelector('[aria-current=step]').dataset.guideStep`),'account');
      await click('暂时跳过');await wait(`!document.querySelector('.first-publish-guide')`);
      await new Promise(resolve=>{win.webContents.once("did-finish-load",resolve);win.reload();});await wait(`!document.querySelector('.guide-reopen').disabled`);
      assert.equal(await run(`!!document.querySelector('.first-publish-guide')`),false);
      await click('首次发布');await count(0);
      await step('account');await wait(`!!document.querySelector('.account-panel')`);
      assert.equal(await run(`window.fixture.publishCalls`),0);
      await run(`document.querySelector('.account-card .settings-actions button').click()`);await wait(`!document.querySelector('.busy-bar')`);await count(0);
      await run(`document.querySelector('.account-card .settings-actions button:nth-child(2)').click()`);await count(1);
      await step('media');await wait(`document.querySelector('h1')?.textContent==='素材库'`);
      await click('导入图片 / 视频');await count(2);
      await run(`document.querySelector('.image-card').click()`);
      await step('copy');await wait(`!!document.querySelector('#shared-caption')`);
      await run(`const editor=document.querySelector('#shared-caption');editor.textContent='My first post';editor.dispatchEvent(new InputEvent('input',{bubbles:true}));`);
      await click('创建草稿');await count(3);
      await step('submit');await wait(`!!document.querySelector('.publish-preview') && document.querySelectorAll('.draft-select-row input:checked').length===1`);
      assert.equal(await run(`window.fixture.publishCalls`),0,'guide navigation must never submit');
      await click('提交选中的 1 条');await count(4);
      await step('result');await wait(`document.querySelector('h1')?.textContent==='发布队列'`);await count(4);
      assert.equal(await run(`window.fixture.publishCalls`),1,'reviewing uncertain result must not retry');
      await run(`const d=window.fixture.drafts[0];d.status='local_scheduled';d.browserPublish=undefined;window.fixture.progress(structuredClone(d));`);
      await step('result');await wait(`document.querySelector('h1')?.textContent==='本地定时任务'`);await count(4);
      await run(`const d=window.fixture.drafts[0];d.status='published';d.browserPublish={state:'succeeded',message:'发布成功'};window.fixture.progress(structuredClone(d));`);
      await step('result');await count(5);
      assert.equal(await run(`document.querySelector('h1').textContent`),'发布记录');
      await click('收起引导');await new Promise(resolve=>{win.webContents.once("did-finish-load",resolve);win.reload();});await wait(`!document.querySelector('.guide-reopen').disabled`);
      await click('首次发布');await count(5);
      // Corrupted preferences fall back to a new checklist.
      await run(`localStorage.setItem('fanzy-reach.first-publish.v1','{broken')`);await new Promise(resolve=>{win.webContents.once("did-finish-load",resolve);win.reload();});await count(0);
      for(const language of ['en','ja','ko','zh-CN']) {
        await run(`const select=document.querySelector('.language-select select');select.value=${JSON.stringify(language)};select.dispatchEvent(new Event('change',{bubbles:true}));`);
        await wait(`document.documentElement.lang===${JSON.stringify(language)}`);
        assert.equal(await run(`document.documentElement.scrollWidth<=innerWidth`),true);
        if(language!=='zh-CN')assert.equal(await run(`/[\u4e00-\u9fff]/.test(document.querySelector('.first-publish-guide header strong').textContent)`),language==='ja');
      }
      win.setSize(1100,900);await new Promise(r=>setTimeout(r,100));assert.equal(await run(`document.querySelector('.first-publish-guide').scrollWidth<=document.querySelector('.first-publish-guide').clientWidth && document.querySelector('.first-publish-guide').getBoundingClientRect().right<=document.documentElement.clientWidth`),true);
      win.setSize(1440,1000);await new Promise(r=>setTimeout(r,100));
      win.showInactive();await run(`scrollTo(0,0)`);await new Promise(r=>setTimeout(r,250));
      fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/first-publish-guide.png',(await win.webContents.capturePage()).toPNG());
      console.log('PASS: first-run progress, skip/reopen/reload, actual login/media/copy milestones, safe navigation, uncertain/scheduled not completion, result review, corrupted storage and four languages');
      win.destroy();app.exit(0);
    }catch(error){console.error(error);win.destroy();app.exit(1);}
  });
}
