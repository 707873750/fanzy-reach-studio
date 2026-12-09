// Isolated fixture test: no real accounts, network requests, or publishing.
if (process.type === 'renderer') {
  require('./i18n-desktop.cjs');
  window.fixture.expired = true;
  window.fixture.allowDiscard = false;
  window.fixture.prompts = 0;
  window.confirm = () => { window.fixture.prompts++; return window.fixture.allowDiscard; };
  Object.assign(window.reach, {
    setUnsavedChanges: warning => { window.fixture.closeWarning = warning; },
    getSettings: async () => ({backendLoggedIn:!window.fixture.expired,backendSessionExpired:window.fixture.expired}),
    backendLogin: async () => { window.fixture.expired=false; return {backendLoggedIn:true,backendSessionExpired:false}; },
    backendAccount: async () => ({user:{name:'fixture',balance:30},checkedIn:true,config:{cost:10,checkinReward:30,providerReady:true,enabled:true},ledger:[]}),
    updateDraft: async (id, patch) => {
      if(window.fixture.saveFails) throw Error('fixture-save-failed');
      const draft=window.fixture.drafts.find(d=>d.id===id);
      Object.assign(draft,patch,{updatedAt:new Date(Date.now()+window.fixture.prompts).toISOString()});
      return structuredClone(draft);
    }
  });
} else {
  const {app,BrowserWindow}=require('electron');
  const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  app.disableHardwareAcceleration();
  app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'fanzy-session-draft-')));
  app.whenReady().then(async()=>{
    const win=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{preload:__filename,sandbox:false,contextIsolation:false}});
    const run=code=>win.webContents.executeJavaScript(code,true);
    const wait=async code=>{for(let i=0;i<150;i++){if(await run(code))return;await new Promise(r=>setTimeout(r,20));}throw Error('Timed out: '+code);};
    const click=async text=>run(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`);
    const edit=async text=>{await run(`(()=>{const e=document.querySelector('#draft-caption');e.innerHTML=${JSON.stringify(text)};e.dispatchEvent(new InputEvent('input',{bubbles:true}));})()`);await wait(`!!document.querySelector('.draft-unsaved')`);};
    try {
      await win.loadFile(path.resolve('out/renderer/index.html'));
      await wait(`!!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='重新登录 AI 账户')`);
      await click('重新登录 AI 账户');await wait(`document.activeElement?.id==='backend-user'`);
      await run(`(()=>{const e=document.querySelector('#backend-password');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'fixture-password');e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await run(`document.querySelector('.backend-login-fields').closest('form').requestSubmit()`);
      await wait(`!Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='重新登录 AI 账户')`);
      await run(`document.querySelectorAll('.nav-item')[2].click()`);
      await wait(`!!document.querySelector('.draft-row')`);
      await run(`document.querySelectorAll('.draft-row')[0].click()`);
      await wait(`document.querySelector('#draft-caption')?.textContent==='文案 plain'`);
      assert.equal(await run(`!!document.querySelector('.draft-unsaved')`),false);
      await edit('unsaved copy');
      await wait(`!!window.fixture.closeWarning`);
      await run(`document.querySelectorAll('.draft-row')[1].click()`);
      assert.equal(await run(`document.querySelector('#draft-caption').textContent`),'unsaved copy');
      await run(`document.querySelectorAll('.nav-item')[1].click()`);
      assert.equal(await run(`document.querySelector('h1').textContent`),'发布队列');
      assert.equal(await run(`window.fixture.prompts`),2);
      assert.equal(await run(`(()=>{const e=new Event('beforeunload',{cancelable:true});return !window.dispatchEvent(e);})()`),true);
      await run(`window.fixture.saveFails=true`);await click('保存修改');
      await wait(`document.querySelector('.notice')?.textContent.includes('fixture-save-failed')`);
      assert.equal(await run(`document.querySelector('#draft-caption').textContent`),'unsaved copy');
      assert.equal(await run(`!!window.fixture.closeWarning`),true);
      await run(`window.fixture.saveFails=false`);await click('保存修改');
      await wait(`!document.querySelector('.draft-unsaved') && !window.fixture.closeWarning`);
      await run(`document.querySelectorAll('.draft-row')[1].click()`);
      await wait(`document.querySelector('#draft-caption')?.textContent==='文案 failed'`);
      assert.equal(await run(`window.fixture.prompts`),2);
      await edit('discard me');await run(`window.fixture.allowDiscard=true`);
      await run(`document.querySelectorAll('.nav-item')[1].click()`);
      await wait(`document.querySelector('h1')?.textContent==='素材库'`);
      await run(`document.querySelectorAll('.nav-item')[2].click()`);
      await wait(`document.querySelector('#draft-caption')?.textContent==='文案 failed'`);
      assert.equal(await run(`!!document.querySelector('.draft-unsaved')`),false);
      // Non-copy fields must also participate in protection.
      await run(`(()=>{const e=document.querySelector('#draft-account');e.add(new Option('Fixture account','other'));e.value='other';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      await wait(`!!document.querySelector('.draft-unsaved')`);
      await click('保存修改');await wait(`!document.querySelector('.draft-unsaved')`);
      assert.equal(await run(`window.fixture.drafts.find(d=>d.id==='failed').accountId`),'other');
      console.log('PASS: expired-session recovery, unsaved status, cancelled navigation, failed/successful save, explicit discard, close signal and account edits');
    } catch(error){console.error(error);process.exitCode=1;}
    finally{win.destroy();app.exit(process.exitCode||0);}
  });
}
