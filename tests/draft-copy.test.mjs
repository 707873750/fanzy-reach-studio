import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const source = await fs.readFile('src/shared/draft-copy.ts','utf8');
const compiled = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {applyCaptionPatch,canEditCopy} = await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const lifecycleSource = await fs.readFile('src/shared/draft-lifecycle.ts', 'utf8');
const lifecycleCompiled = ts.transpileModule(lifecycleSource, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const lifecycle = await import('data:text/javascript;base64,' + Buffer.from(lifecycleCompiled).toString('base64'));
const defaultsSource=await fs.readFile('src/shared/platform-defaults.ts','utf8');
const defaultsCompiled=ts.transpileModule(defaultsSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const defaultsModule=await import('data:text/javascript;base64,'+Buffer.from(defaultsCompiled).toString('base64'));
const make=(id,extra={})=>({id,copyGroupId:'batch',captionMode:'shared',sharedCaption:'统一原文',caption:'统一原文',independentCaption:'独立备份',status:'draft',title:'标题',boardName:'test',xScheduledAt:'2030-01-01',...extra});
const a=make('instagram'), b=make('pinterest'), x=make('x',{captionMode:'independent',caption:'X 专属'});
const completed=make('done',{status:'published'}), uncertain=make('unsure',{browserPublish:{state:'uncertain'}}), other=make('other',{copyGroupId:'another'});
let drafts=[a,b,x,completed,uncertain,other];
applyCaptionPatch(drafts,a,{caption:'新统一文案'},'1');
assert.equal(b.caption,'新统一文案');assert.equal(x.caption,'X 专属');assert.equal(x.sharedCaption,'新统一文案');
assert.equal(completed.caption,'统一原文');assert.equal(uncertain.caption,'统一原文');assert.equal(other.caption,'统一原文');
assert.equal(b.boardName,'test');assert.equal(b.title,'标题');assert.equal(b.xScheduledAt,'2030-01-01');
applyCaptionPatch(drafts,x,{captionMode:'shared',caption:'不应覆盖'},'2');
assert.equal(x.caption,'新统一文案');assert.equal(x.independentCaption,'X 专属');
applyCaptionPatch(drafts,x,{captionMode:'independent'},'3');assert.equal(x.caption,'X 专属');
applyCaptionPatch(drafts,x,{caption:''},'4');assert.equal(x.caption,'');
applyCaptionPatch(drafts,x,{captionMode:'shared'},'5');
applyCaptionPatch(drafts,x,{captionMode:'independent'},'6');assert.equal(x.caption,'');
// Persistence round-trip, including independent drafts receiving shared version updates.
drafts=JSON.parse(JSON.stringify(drafts));
applyCaptionPatch(drafts,drafts[2],{captionMode:'shared'},'7');assert.equal(drafts[2].caption,'新统一文案');
const legacy=make('legacy',{copyGroupId:undefined,captionMode:undefined,caption:'旧草稿'});
applyCaptionPatch([legacy],legacy,{caption:'仍可编辑'},'8');assert.equal(legacy.caption,'仍可编辑');
assert.throws(()=>applyCaptionPatch([legacy],legacy,{captionMode:'shared'},'9'),/关联批次/);
for(const state of ['running','uncertain','scheduled','succeeded']) assert.equal(canEditCopy(make(state,{browserPublish:{state}})),false);
console.log('PASS: shared/independent captions, mode round-trips, persistence, legacy drafts and protected results');

// Exercise the real service creation/update path with an isolated in-memory store.
let data={images:Array.from({length:5},(_,i)=>({id:String(i)})),drafts:[],settings:{}};
let persisted;
const store={getStore:()=>data,findDraft:id=>data.drafts.find(d=>d.id===id),platformBatchSize:p=>p==='instagram'?10:p==='x'?4:1,
  recycleDrafts:ids=>{data.trash??={images:[],drafts:[]};data.trash.drafts.push(...data.drafts.filter(d=>ids.has(d.id)).map(d=>({...d,deletedAt:new Date().toISOString()})));},persistStore:async()=>{persisted=JSON.stringify(data);},updateDraftRecord:(id,patch)=>Object.assign(store.findDraft(id),patch)};
const serviceSource=await fs.readFile('src/main/draft-service.ts','utf8');
const serviceCompiled=ts.transpileModule(serviceSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
const nativeRequire=createRequire(import.meta.url);
const videoRules = await import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(await fs.readFile('src/shared/video-rules.ts','utf8'), {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText).toString('base64'));
const sandbox={exports:{},require:name=>name==='./image-render'?{}:name==='./accounts'?{getAccount:(platform,id)=>({id:id||`default-${platform}`,platform})}:name==='../shared/video-rules'?videoRules:name==='./store'?store:name==='../shared/draft-copy'?{applyCaptionPatch,canEditCopy}:name==='../shared/draft-lifecycle'?lifecycle:name==='../shared/platform-defaults'?defaultsModule:name==='electron'?{}:name==='sharp'?()=>{}:nativeRequire(name)};
vm.runInNewContext(serviceCompiled,sandbox);
const svc=sandbox.exports;
const batch=await svc.createDrafts(['0','1','2','3','4'],['instagram','x','pinterest'],{sharedCaption:'共用正文',platforms:{instagram:{mode:'shared',caption:'IG 备份'},x:{mode:'independent',caption:'X 专属'},pinterest:{mode:'shared',caption:''}}});
assert.equal(batch.length,8);assert.equal(new Set(batch.map(d=>d.copyGroupId)).size,1);
assert.equal(batch.filter(d=>d.platform==='x').length,2);
assert.ok(batch.filter(d=>d.platform==='x').every(d=>d.caption==='X 专属'));
assert.ok(batch.filter(d=>d.platform!=='x').every(d=>d.caption==='共用正文'));
const groupId=batch[0].id;
await svc.updateDraft(groupId,{caption:'统一更新'});
data=JSON.parse(persisted);
assert.equal(data.drafts.filter(d=>d.caption==='统一更新').length,6);
assert.equal(data.drafts.filter(d=>d.caption==='X 专属').length,2);
await svc.updateDraft(groupId,{captionMode:'independent'});
assert.equal(store.findDraft(groupId).caption,'IG 备份');
const legacyBatch=await svc.createDrafts(['0'],['x']);assert.equal(legacyBatch[0].captionMode,'independent');
console.log('PASS: real draft service batch splitting, shared saves, persistence and backwards-compatible creation');

const {defaultPlatformSettings,validatePlatformDefaults,readPlatformDefaults}=defaultsModule;
assert.equal(readPlatformDefaults().x.imagesPerDraft,4);
assert.throws(()=>validatePlatformDefaults('x',{...defaultPlatformSettings().x,imagesPerDraft:5}));
assert.throws(()=>validatePlatformDefaults('x',{...defaultPlatformSettings().x,scheduleDelayMinutes:3}));
const settingsSource=await fs.readFile('src/main/platform-settings.ts','utf8');
const settingsSandbox={exports:{},require:sandbox.require};
vm.runInNewContext(ts.transpileModule(settingsSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,settingsSandbox);
const settingsSvc=settingsSandbox.exports;
const oldDrafts=JSON.stringify(data.drafts);
await settingsSvc.savePlatformDefaults('pinterest',{...defaultPlatformSettings().pinterest,boardName:'test',title:'默认标题',hashtags:['#Pin']});
await settingsSvc.savePlatformDefaults('x',{...defaultPlatformSettings().x,imagesPerDraft:2,scheduleDelayMinutes:60,hashtags:['#X']});
await settingsSvc.savePlatformDefaults('instagram',{...defaultPlatformSettings().instagram,imagesPerDraft:3,hashtags:['#IG']});
data=JSON.parse(persisted);
assert.equal(JSON.stringify(data.drafts),oldDrafts);
assert.equal(settingsSvc.getPlatformDefaults().pinterest.boardName,'test');
assert.equal(settingsSvc.getPlatformDefaults().x.scheduleDelayMinutes,60);
const started=Date.now();
const configured=await svc.createDrafts(['0','1','2','3','4'],['instagram','x','pinterest']);
assert.equal(configured.filter(d=>d.platform==='instagram').length,2);
assert.equal(configured.filter(d=>d.platform==='x').length,3);
assert.ok(configured.filter(d=>d.platform==='pinterest').every(d=>d.boardName==='test'&&d.title==='默认标题'&&d.hashtags[0]==='#Pin'&&d.xScheduledAt===null));
assert.ok(configured.filter(d=>d.platform==='x').every(d=>Date.parse(d.xScheduledAt)>=started+3600000&&Date.parse(d.xScheduledAt)<=Date.now()+3600000&&d.hashtags[0]==='#X'&&!d.boardName));
const pin=configured.find(d=>d.platform==='pinterest');
await svc.updateDraft(pin.id,{boardName:'另一图板'});assert.equal(settingsSvc.getPlatformDefaults().pinterest.boardName,'test');
await settingsSvc.savePlatformDefaults('x',defaultPlatformSettings().x);
assert.equal(settingsSvc.getPlatformDefaults().pinterest.boardName,'test');
assert.equal(settingsSvc.getPlatformDefaults().instagram.imagesPerDraft,3);
console.log('PASS: isolated platform settings, validated saves, persisted defaults, creation inheritance and per-draft overrides');
assert.equal(readPlatformDefaults({x:{imagesPerDraft:2}}).tiktok.imagesPerDraft,35);
assert.throws(()=>validatePlatformDefaults('tiktok',{...defaultPlatformSettings().tiktok,imagesPerDraft:36}));
data.images=Array.from({length:36},(_,i)=>({id:String(i)}));
const tikTokBatch=await svc.createDrafts(data.images.map(i=>i.id),['tiktok'],{sharedCaption:'Photo story',platforms:{tiktok:{mode:'shared',caption:''}}});
assert.deepEqual(Array.from(tikTokBatch,d=>d.imageIds.length),[35,1]);
assert.ok(tikTokBatch.every(d=>d.caption==='Photo story'&&d.xScheduledAt===null&&!d.boardName));
assert.deepEqual(Array.from(tikTokBatch[0].imageIds),data.images.slice(0,35).map(i=>i.id));
console.log('PASS: TikTok defaults migration, photo limits, ordered grouping and shared captions');
assert.equal(readPlatformDefaults({x:{imagesPerDraft:2}}).bluesky.imagesPerDraft,4);
assert.throws(()=>validatePlatformDefaults('bluesky',{...defaultPlatformSettings().bluesky,imagesPerDraft:5}));
const blueskyBatch=await svc.createDrafts(['0','1','2','3','4'],['bluesky'],{sharedCaption:'Blue sky',platforms:{bluesky:{mode:'shared',caption:''}}});
assert.deepEqual(Array.from(blueskyBatch,d=>d.imageIds.length),[4,1]);
assert.equal(blueskyBatch[0].caption,'Blue sky');
assert.equal(blueskyBatch[0].platform,'bluesky');
console.log('PASS: Bluesky defaults migration, photo limits, grouping and shared copy');
assert.equal(readPlatformDefaults({x:{imagesPerDraft:2}}).facebook.imagesPerDraft,10);
assert.throws(()=>validatePlatformDefaults('facebook',{...defaultPlatformSettings().facebook,imagesPerDraft:11}));
const facebookBatch=await svc.createDrafts(data.images.slice(0,11).map(i=>i.id),['facebook'],{sharedCaption:'Facebook photos',platforms:{facebook:{mode:'shared',caption:''}}});
assert.deepEqual(Array.from(facebookBatch,d=>d.imageIds.length),[10,1]);
assert.ok(facebookBatch.every(d=>d.caption==='Facebook photos'));
console.log('PASS: Facebook defaults migration, image limits and shared copy');

// Existing successful records move out of the queue without a data migration.
const records = [make('published', {status:'published'}), make('platform-scheduled', {status:'platform_scheduled'}),
  make('succeeded', {browserPublish:{state:'succeeded'}}), make('scheduled-browser', {browserPublish:{state:'scheduled'}})];
const protectedDrafts = [make('running', {browserPublish:{state:'running'}}), make('uncertain', {browserPublish:{state:'uncertain'}})];
const editable = [make('local-reminder', {status:'scheduled'}), make('failed', {browserPublish:{state:'needs_attention'}}), make('plain')];
assert.ok(records.every(lifecycle.isPublishRecord));
assert.ok([...protectedDrafts, ...editable].every(d => !lifecycle.isPublishRecord(d)));
assert.ok([...records, ...protectedDrafts].every(d => !lifecycle.canDeleteDraft(d)));
assert.ok(editable.every(lifecycle.canDeleteDraft));
data.drafts = [...records, ...protectedDrafts, ...editable];
const beforeDelete = JSON.stringify(data);
const beforePersisted = persisted;
for (const protectedDraft of [...records, ...protectedDrafts]) {
  await assert.rejects(svc.deleteDrafts(['plain', protectedDraft.id]), /不能删除/);
  await assert.rejects(svc.deleteDraft(protectedDraft.id), /不能删除/);
  assert.equal(JSON.stringify(data), beforeDelete, 'invalid batches leave all records untouched');
  assert.equal(persisted, beforePersisted, 'invalid batches do not write to storage');
}
for (const invalid of [null, [], 'plain', [null], [''], ['plain', 'missing']]) {
  await assert.rejects(svc.deleteDrafts(invalid));
  assert.equal(JSON.stringify(data), beforeDelete);
}
const assetsBefore = JSON.stringify(data.images);
assert.equal(await svc.deleteDrafts(['plain', 'failed', 'plain']), 2);
assert.equal(JSON.stringify(data.images), assetsBefore, 'deleting drafts preserves library assets');
data = JSON.parse(persisted);
assert.ok(!data.drafts.some(d => ['plain', 'failed'].includes(d.id)));
assert.equal(data.drafts.length, records.length + protectedDrafts.length + 1);
await svc.deleteDraft('local-reminder');
assert.equal(data.drafts.length, records.length + protectedDrafts.length);
console.log('PASS: history separation, atomic bulk deletion, protected results, validation, deduplication and persistence');

data.drafts = [...records, ...protectedDrafts, ...editable];
const historyBeforeDelete = JSON.stringify(data);
const historyBeforePersisted = persisted;
for (const draft of [...protectedDrafts, ...editable]) {
  await assert.rejects(svc.deletePublishRecords(['published', draft.id]), /只能删除/);
  assert.equal(JSON.stringify(data), historyBeforeDelete, 'mixed batches preserve every record and draft');
  assert.equal(persisted, historyBeforePersisted);
}
for (const invalid of [null, [], 'published', [null], [''], ['published', 'missing']]) {
  await assert.rejects(svc.deletePublishRecords(invalid));
  assert.equal(JSON.stringify(data), historyBeforeDelete);
}
for (const state of ['running']) {
  const inconsistent = make('inconsistent', {status:'published',browserPublish:{state}});
  assert.equal(lifecycle.canDeletePublishRecord(inconsistent), false);
  data.drafts.push(inconsistent);
  await assert.rejects(svc.deletePublishRecords(['published', 'inconsistent']), /只能删除/);
  data.drafts.pop();
  assert.equal(JSON.stringify(data), historyBeforeDelete);
}
const manuallyCompleted = make('manual-completion', {status:'published',browserPublish:{state:'uncertain'}});
assert.equal(lifecycle.canDeletePublishRecord(manuallyCompleted), true);
data.drafts.push(manuallyCompleted);
assert.equal(await svc.deletePublishRecords(['manual-completion']), 1);
assert.equal(await svc.deletePublishRecords(['published']), 1);
assert.equal(await svc.deletePublishRecords(['platform-scheduled', 'succeeded', 'scheduled-browser', 'succeeded']), 3);
data = JSON.parse(persisted);
assert.equal(JSON.stringify(data.drafts), JSON.stringify([...protectedDrafts, ...editable]), 'history deletion preserves unfinished drafts');
assert.equal(JSON.stringify(data.images), assetsBefore, 'history deletion preserves library images');
console.log('PASS: single/bulk history deletion, scheduled records, atomic validation, protected tasks, deduplication and persistence');

const scheduledTime=new Date(Date.now()+3600000).toISOString();
data.drafts=[make('local-edit',{platform:'bluesky',status:'local_scheduled',publishAt:scheduledTime,scheduleMode:'local'})];
await svc.updateDraft('local-edit',{caption:'Updated scheduled copy',publishAt:scheduledTime});
assert.equal(data.drafts[0].status,'local_scheduled','saving unchanged time retains queued job');
await assert.rejects(svc.scheduleDraft('local-edit',scheduledTime),/取消定时/);
await svc.updateDraft('local-edit',{publishAt:null});
assert.equal(data.drafts[0].status,'draft');
assert.equal(data.drafts[0].publishAt,null);
assert.equal(data.drafts[0].scheduleMode,null);
await assert.rejects(svc.updateDraft('local-edit',{publishAt:'bad-date'}),/5 分钟/);
for(const platform of ['instagram','pinterest','tiktok','bluesky']) {
  await settingsSvc.savePlatformDefaults(platform,{...defaultPlatformSettings()[platform],scheduleDelayMinutes:60});
  const created=await svc.createDrafts(['0'],[platform]);
  assert.ok(Date.parse(created[0].publishAt)>Date.now()+3500000);
  assert.equal(created[0].status,'draft','defaults never auto-arm a newly created draft');
}
console.log('PASS: scheduling defaults on all platforms, persistence, cancellation, reminder isolation and validation');

const localTask = id => make(id, {status:'local_scheduled', publishAt:scheduledTime, scheduleMode:'local'});
data.drafts = [localTask('local-a'), localTask('local-b'), ...records, ...editable,
  ...['running','uncertain'].map(state => ({...localTask(state), browserPublish:{state}}))];
assert.equal(lifecycle.isLocalScheduledDraft(data.drafts[0]), true);
assert.ok([...records,...editable].every(d => !lifecycle.isLocalScheduledDraft(d)));
const localBefore = JSON.stringify(data);
for (const invalid of [null, [], 'local-a', [null], [''], ['local-a','missing'],
  ...[...records,...editable,...protectedDrafts].map(d => ['local-a',d.id])]) {
  await assert.rejects(svc.deleteLocalScheduledDrafts(invalid));
  assert.equal(JSON.stringify(data), localBefore, 'invalid or stale batches never partially delete tasks');
}
assert.equal(await svc.deleteLocalScheduledDrafts(['local-a','local-a']), 1);
assert.equal(await svc.deleteLocalScheduledDrafts(['local-b']), 1);
data = JSON.parse(persisted);
assert.ok(!data.drafts.some(d => ['local-a','local-b'].includes(d.id)), 'removed tasks stay deleted after reload');
assert.equal(JSON.stringify(data.images), assetsBefore, 'scheduled deletion preserves media');
console.log('PASS: local schedule deletion, state validation, protected tasks, atomic batches and persistence');
