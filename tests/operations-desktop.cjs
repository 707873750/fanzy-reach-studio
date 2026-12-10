// Isolated renderer fixture: no real accounts, files or platform requests.
if(process.argv.includes('--main-smoke')) {
  const {app,BrowserWindow,powerMonitor,net}=require('electron'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fanzy-main-smoke-'));
  app.setPath('userData',root);app.disableHardwareAcceleration();
  fs.mkdirSync(path.join(root,'assets'));fs.mkdirSync(path.join(root,'thumbnails'));
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZl8AAAAASUVORK5CYII=','base64');
  fs.writeFileSync(path.join(root,'assets','image.png'),pixel);fs.writeFileSync(path.join(root,'thumbnails','image.webp'),pixel);
  fs.writeFileSync(path.join(root,'reach-data.json'),JSON.stringify({images:[{id:'fixture',fileName:'fixture.png',mimeType:'image/png',width:1,height:1,size:pixel.length,sha256:'fixture',createdAt:new Date().toISOString(),originalPath:path.join(root,'assets','image.png'),thumbnailPath:path.join(root,'thumbnails','image.webp')}],drafts:[],settings:{}}));
  require('../out/main/index.js');
  (async()=>{
    try {
      let win;
      for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win&&!win.webContents.isLoading()&&await win.webContents.executeJavaScript(`!!window.reach&&!!document.querySelector('.image-card')`).catch(()=>false))break;await new Promise(r=>setTimeout(r,50));}
      assert.ok(win);
      const api=code=>win.webContents.executeJavaScript(code,true);
      assert.equal(await api(`!!document.querySelector('vite-error-overlay')`),false,'renderer must load without a Vite error overlay');
      assert.ok(await api(`(async()=>{const image=document.querySelector('.brand-mark');await image.decode();return image.naturalWidth;})()`)>0,'app logo must load in both development and production');
      assert.equal((await net.fetch(await api(`document.querySelector('link[rel="icon"]').href`))).status,200,'favicon must resolve');
      assert.equal((await api(`window.reach.getDesktopSettings()`)).closeToTray,true);
      assert.equal((await net.fetch('fanzy-media://thumbnail/fixture')).status,200);
      assert.equal((await net.fetch('fanzy-media://thumbnail/missing')).status,404);
      assert.equal((await net.fetch('fanzy-media://other/fixture')).status,404);
      assert.equal(await api(`(async()=>{const image=document.querySelector('.image-card img');image.loading='eager';await image.decode();return image.naturalWidth;})()`),1);
      win.close();await new Promise(r=>setTimeout(r,100));assert.ok(!win.isDestroyed());assert.equal(win.isVisible(),false);
      assert.ok(powerMonitor.listenerCount('resume')>0);powerMonitor.emit('resume');
      assert.ok(fs.readdirSync(path.join(root,'backups')).some(n=>n.endsWith('.json')));
      await api(`window.reach.saveDesktopSettings({closeToTray:false,openAtLogin:false})`);
      assert.equal((await api(`window.reach.getDesktopSettings()`)).closeToTray,false);
      console.log('PASS: real main/preload/renderer, app logo and favicon, thumbnail protocol and cache path, invalid routes, close-to-tray, resume hook, automatic snapshot, persisted preferences');
      app.exit(0);
    }catch(error){console.error(error);app.exit(1);}
  })();
} else if(process.type==='renderer') {
  require('./draft-workflow-desktop.cjs');
  // Manual confirmation can retain the earlier uncertain browser result.
  window.fixture.drafts.find(d=>d.id==='published').browserPublish={state:'uncertain',message:'Old browser result'};
  window.fixture.images=Array.from({length:5000},(_,i)=>({id:'asset-'+i,fileName:'Asset '+i+'.jpg',width:800,height:600,mimeType:'image/jpeg',tags:[]}));
  window.fixture.desktop={closeToTray:true,openAtLogin:false,loginSupported:true};
  window.fixture.trash=[{id:'trash',kind:'image',name:'Deleted image',deletedAt:new Date().toISOString()}];
  window.fixture.accounts=[{id:'default-x',platform:'x',name:'Brand X'}];
  Object.assign(window.reach,{
    listAccounts:async()=>structuredClone(window.fixture.accounts),
    getContentStyles:async()=>[],getPlatformDefaults:async()=>Object.fromEntries(['x','instagram','facebook','bluesky','pinterest','tiktok'].map(p=>[p,{imagesPerDraft:1,hashtags:[],boardName:'',title:'',scheduleDelayMinutes:0}])),
    getGeneratedImage:async()=>null,
    getDesktopSettings:async()=>({...window.fixture.desktop}),
    saveDesktopSettings:async s=>{window.fixture.desktop={...s,loginSupported:true};return window.fixture.desktop;},
    listBackups:async()=>[{id:'1.json',createdAt:new Date().toISOString(),images:5000,drafts:5}],
    listTrash:async()=>structuredClone(window.fixture.trash),
    restoreTrash:async(id,kind)=>{window.fixture.restored={id,kind};window.fixture.trash=[];},
    exportBackup:async()=>{window.fixture.exported=true;return 'fixture/backup';},
    restoreBackup:async()=>{window.fixture.backupRestored=true;return true;},
    checkAccount:async id=>{const check={state:'available',checkedAt:new Date().toISOString(),message:'Detected login',identity:'/brand'};window.fixture.accounts.find(a=>a.id===id).check=check;return check;},
    exportReport:async()=>true,
    backendAccount:async()=>null
  });
} else {
  const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
  app.disableHardwareAcceleration();app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'fanzy-operations-ui-')));
  app.whenReady().then(async()=>{
    const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{preload:__filename,sandbox:false,contextIsolation:false,backgroundThrottling:false}});
    win.webContents.on('console-message',(_event,_level,message)=>{if(/Error|error/.test(message))console.error(message);});
    const run=async code=>{try{return await win.webContents.executeJavaScript(code,true);}catch(error){console.error(code);throw error;}};
    const wait=async code=>{for(let i=0;i<150;i++){if(await run(code))return;await new Promise(r=>setTimeout(r,30));}throw Error('Timeout '+code);};
    const click=async text=>run(`Array.from(document.querySelectorAll('button')).find(b=>(b.textContent.trim()===${JSON.stringify(text)}||(b.classList.contains('nav-item')&&b.textContent.trim().startsWith(${JSON.stringify(text)})))).click()`);
    try {
      await win.loadFile(path.resolve('out/renderer/index.html'));await wait(`!!document.querySelector('.virtual-grid')`);
      assert.ok(await run(`document.querySelectorAll('.image-card').length<60`));
      await run(`(()=>{const e=document.querySelector('.virtual-grid');e.scrollTop=e.scrollHeight;e.dispatchEvent(new Event('scroll',{bubbles:true}));})()`);
      await wait(`document.querySelector('.virtual-grid').textContent.includes('Asset 4999.jpg')`);
      assert.ok(await run(`document.querySelectorAll('.image-card').length<60`));
      await click('设置与账号');await wait(`!!document.querySelector('.maintenance-panel input')`);
      await run(`document.querySelector('.maintenance-panel input').click()`);await wait(`window.fixture.desktop.closeToTray===false`);
      await click('导出完整备份');await wait(`window.fixture.exported`);
      await click('恢复');await wait(`!!window.fixture.restored`);assert.deepEqual(await run(`window.fixture.restored`),{id:'trash',kind:'image'});
      await click('检查账号状态');await wait(`document.querySelector('.account-health').textContent.includes('/brand')`);
      await click('发布运营');await wait(`document.querySelectorAll('.exception-list article').length===2`);
      await click('发布复盘');await wait(`!!document.querySelector('.operations-panel .stats-grid')`);
      assert.equal(await run(`document.querySelector('.operations-panel .stat-card:last-child strong').textContent`),'33%');
      assert.ok(await run(`!document.querySelector('.operations-panel').textContent.includes('互动')`));
      await click('发布记录');await wait(`!!document.querySelector('.draft-detail')`);
      assert.equal(await run(`document.querySelectorAll('.draft-detail input:not([readonly]),.draft-detail textarea').length`),0);
      await click('发布运营');await click('发布复盘');await wait(`!!document.querySelector('.operations-panel .stats-grid')`);
      win.showInactive();await run(`window.scrollTo(0,0)`);await new Promise(r=>setTimeout(r,250));
      fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/operations-review.png',(await win.webContents.capturePage()).toPNG());
      assert.ok(await run(`document.documentElement.scrollWidth<=window.innerWidth`));
      console.log('PASS: 5000-item virtual grid, last-item access, tray settings, backup export, trash restore, account check, exception center, report denominator, read-only history, layout');
      win.destroy();app.exit(0);
    }catch(error){console.error(error);win.destroy();app.exit(1);}
  });
}
