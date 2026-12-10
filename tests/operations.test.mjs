import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url),root=fs.mkdtempSync(path.join(os.tmpdir(),'fanzy-operations-')),cache=new Map();
let currentTime=Date.now();
class Clock extends Date {static now(){return currentTime;}}
function load(file) {
  file=path.resolve(file);if(cache.has(file))return cache.get(file);
  const exports={};cache.set(file,exports);
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  vm.runInNewContext(code,{exports,Buffer,process,console,URL,Date:Clock,require:name=>name==='electron'?{app:{getPath:()=>root}}:name.startsWith('.')?load(path.resolve(path.dirname(file),name+'.ts')):require(name)});
  return exports;
}
try {
  const store=load('src/main/store.ts');await store.initStore();const data=store.getStore();
  const paths=store.getAppPaths(),backup=load('src/main/backup-service.ts');
  fs.writeFileSync(path.join(paths.assets,'photo.jpg'),'original');fs.writeFileSync(path.join(paths.thumbnails,'photo.webp'),'thumbnail');
  const asset={id:'photo',fileName:'photo.jpg',mimeType:'image/jpeg',width:800,height:600,size:8,sha256:'x',createdAt:new Date().toISOString(),originalPath:path.join(paths.assets,'photo.jpg'),thumbnailPath:path.join(paths.thumbnails,'photo.webp')};
  data.images=[asset];data.settings.backendTokenEncrypted='secret-never-export';
  const draft={id:'draft',platform:'x',accountId:'default-x',imageIds:['photo'],title:'test',caption:'body',hashtags:['topic'],altText:'',status:'local_scheduled',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),publishAt:'2030-01-01T00:00:00Z'};
  data.drafts=[draft,{...draft,id:'uncertain',status:'prepared',browserPublish:{state:'uncertain',message:'Check platform'}},{...draft,id:'published',status:'published'}];
  data.settings.contentSeries=[{id:'series',name:'Weekly',paused:false,slots:[{weekday:1,time:'09:00'}]}];
  data.drafts[0].seriesId='series';
  await store.persistStore();
  for(let i=0;i<9;i++){currentTime+=3600001;await store.persistStore();}
  assert.equal((await backup.listBackups()).length,7,'rotate hourly snapshots to seven entries');
  const snapshotNames=fs.readdirSync(path.join(root,'backups')).sort();
  currentTime+=1000;
  const storeKey=path.resolve('src/main/store.ts');cache.delete(storeKey);
  const restartedStore=load(storeKey);cache.set(storeKey,store);
  await restartedStore.initStore();await restartedStore.persistStore();
  assert.deepEqual(fs.readdirSync(path.join(root,'backups')).sort(),snapshotNames,'restart within an hour must not rotate older snapshots');
  data.accounts.push({id:'deleted-account',platform:'x',name:'Deleted brand',deletedAt:new Date().toISOString()});
  const directory=await backup.exportBackup(root),manifestFile=path.join(directory,'manifest.json');
  const manifest=JSON.parse(fs.readFileSync(manifestFile,'utf8'));
  assert.ok(!fs.readFileSync(manifestFile,'utf8').includes('secret-never-export'));
  assert.ok(!manifest.data.accounts.some(a=>a.id==='deleted-account'),'portable export omits removed accounts');
  // Older v1 exports included tombstones; importing one must not revive it.
  manifest.data.accounts.push({id:'deleted-account',platform:'x',name:'Deleted brand',deletedAt:new Date().toISOString()});
  fs.writeFileSync(manifestFile,JSON.stringify(manifest));
  const inspected=await backup.inspectBackup(manifestFile);
  await backup.restoreBackup(inspected);
  assert.equal(data.images.length,2);assert.equal(data.drafts.length,6);
  assert.equal(data.drafts[0].status,'draft');assert.equal(data.drafts[0].publishAt,null);
  assert.notEqual(data.drafts[0].seriesId,'series');
  assert.equal(data.settings.contentSeries.find(s=>s.id===data.drafts[0].seriesId).paused,true,'restored series are separate and paused');
  assert.notEqual(data.drafts[0].accountId,'default-x');assert.equal(data.drafts[1].browserPublish.state,'uncertain');
  assert.equal(data.settings.backendTokenEncrypted,'secret-never-export');
  assert.equal(fs.readFileSync(data.images[0].originalPath,'utf8'),'original');
  assert.equal(data.accounts.filter(a=>a.name.startsWith('Deleted brand')).length,1,'no restored copy of a deleted unused account');
  const original=manifest.files[0].original;
  const stateBeforeChangedBackup=JSON.stringify(data),assetsBeforeChangedBackup=fs.readdirSync(paths.assets).sort(),thumbsBeforeChangedBackup=fs.readdirSync(paths.thumbnails).sort();
  fs.writeFileSync(path.join(directory,original),'tampered');
  await assert.rejects(backup.restoreBackup(inspected),/恢复期间发生变化/);
  assert.equal(JSON.stringify(data),stateBeforeChangedBackup,'post-inspection changes cannot mutate the live store');
  assert.deepEqual(fs.readdirSync(paths.assets).sort(),assetsBeforeChangedBackup,'failed copy validation removes new files');
  assert.deepEqual(fs.readdirSync(paths.thumbnails).sort(),thumbsBeforeChangedBackup);
  await assert.rejects(backup.inspectBackup(manifestFile),/校验失败/);
  fs.writeFileSync(path.join(directory,original),'original');
  const accountBefore=structuredClone(manifest.data.accounts);
  manifest.data.accounts.push({...manifest.data.accounts[0]});fs.writeFileSync(manifestFile,JSON.stringify(manifest));
  await assert.rejects(backup.inspectBackup(manifestFile),/重复账号/);
  manifest.data.accounts=structuredClone(accountBefore);
  manifest.data.accounts.find(a=>a.id==='default-x').platform='instagram';fs.writeFileSync(manifestFile,JSON.stringify(manifest));
  await assert.rejects(backup.inspectBackup(manifestFile),/账号与草稿平台不匹配/);
  manifest.data.accounts=accountBefore;
  manifest.files[0].original='../reach-data.json';fs.writeFileSync(manifestFile,JSON.stringify(manifest));
  await assert.rejects(backup.inspectBackup(manifestFile),/路径无效/);
  manifest.files[0].original=original;manifest.data.drafts[0].browserPublish={state:'garbage',message:'bad'};fs.writeFileSync(manifestFile,JSON.stringify(manifest));
  await assert.rejects(backup.inspectBackup(manifestFile));
  // Restoring a recycled scheduled task cannot trigger automatic execution.
  data.trash={images:[],drafts:[{...draft,id:'deleted',deletedAt:new Date().toISOString()}]};
  await backup.restoreTrash('deleted','draft');assert.equal(store.findDraft('deleted').status,'draft');assert.equal(store.findDraft('deleted').publishAt,null);
  await assert.rejects(backup.restoreTrash('deleted','draft'));
  data.trash.drafts=[{...draft,id:'legacy',status:'prepared',browserPublish:{state:'succeeded',message:'published'},deletedAt:new Date().toISOString()}];
  await backup.restoreTrash('legacy','draft');assert.equal(store.findDraft('legacy').browserPublish.state,'succeeded','legacy publication must never become a retryable draft');
  const reports=load('src/main/report-service.ts');
  assert.ok(reports.exportReport().startsWith('\uFEFF"id"'));
  const report=load('src/shared/publishing-report.ts').publishingReport([
    {...draft,status:'published'}, {...draft,status:'ready',browserPublish:{state:'needs_attention',message:'offline'}},
    {...draft,status:'prepared',browserPublish:{state:'uncertain'}}, {...draft,status:'ready',browserPublish:{state:'needs_attention',notAttempted:true}},
    {...draft,status:'local_scheduled',browserPublish:{state:'needs_attention'}}, {...draft,status:'platform_scheduled'}]);
  assert.equal(report.successRate,33);assert.equal(report.failed,1);assert.equal(report.uncertain,1);assert.equal(report.scheduled,1);
  const reportModule=load('src/shared/publishing-report.ts');
  const confirmed={...draft,status:'published',browserPublish:{state:'uncertain',message:'old result'}};
  const legacySuccess={...draft,status:'prepared',browserPublish:{state:'succeeded',message:'confirmed'}};
  const legacyScheduled={...draft,status:'prepared',browserPublish:{state:'scheduled',message:'confirmed'}};
  const finalReport=reportModule.publishingReport([confirmed,legacySuccess,legacyScheduled]);
  assert.equal(finalReport.published,2);assert.equal(finalReport.scheduled,1);assert.equal(finalReport.uncertain,0);assert.equal(finalReport.successRate,100);
  assert.equal(reportModule.needsPublishingAttention(confirmed),false,'manually confirmed posts are not exceptions');
  // Corrupt-store recovery preserves the bad file and quarantines unfinished work.
  const backupId=`${Date.now()}.json`;fs.mkdirSync(path.join(root,'backups'),{recursive:true});
  fs.writeFileSync(path.join(root,'backups',backupId),JSON.stringify({...data,images:[asset],drafts:[draft,{...legacySuccess,id:'legacy-success'},{...legacyScheduled,id:'legacy-scheduled'}]}));
  fs.writeFileSync(paths.database,'broken');await backup.recoverCorruptStore(backupId);
  const recovered=JSON.parse(fs.readFileSync(paths.database,'utf8'));
  assert.equal(recovered.drafts[0].browserPublish.state,'uncertain');
  assert.equal(recovered.drafts[1].browserPublish.state,'succeeded');
  assert.equal(recovered.drafts[2].browserPublish.state,'scheduled');
  assert.ok(fs.readdirSync(root).some(n=>n.includes('.damaged-')));
  console.log('PASS: portable backup, restart-safe snapshot rotation, checksum/path/schema validation, changed-file rollback, removed accounts, additive restore, schedule quarantine, trash, CSV export, disjoint report statuses, legacy result recovery');
} finally {fs.rmSync(root,{recursive:true,force:true});}
