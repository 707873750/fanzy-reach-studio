import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url), cache=new Map();
const originalTZ=process.env.TZ;
process.env.TZ='UTC';
let data={drafts:[],images:[{id:'photo',mimeType:'image/jpeg',width:800,height:600}],settings:{}},failWrite=false;
const locked=new Set();
const overrides={
  'src/main/store.ts':{getStore:()=>data,persistStore:async()=>{if(failWrite)throw Error('disk full');}},
  'src/main/browser-publisher.ts':{assertNotPublishing:id=>{if(locked.has(id))throw Error('locked');}},
  'src/main/accounts.ts':{getAccount:(platform,id)=>{if(id==='deleted')throw Error('deleted account');return {platform,id};}}
};
function load(file){
  file=file.replaceAll('\\','/');if(overrides[file])return overrides[file];if(cache.has(file))return cache.get(file);
  const exports={};cache.set(file,exports);
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  vm.runInNewContext(code,{exports,Date,Intl,require:name=>name.startsWith('.')?load(path.posix.normalize(path.posix.join(path.posix.dirname(file),name+'.ts'))):require(name)});
  return exports;
}
const planner=load('src/shared/series-plan.ts'),service=load('src/main/series-service.ts');
const monday='2030-01-07T09:00:00.000Z',now=Date.parse('2030-01-01T00:00:00Z');
const rules=[{weekday:1,time:'09:00'},{weekday:1,time:'18:00'},{weekday:3,time:'12:00'}];
const plain=value=>JSON.parse(JSON.stringify(value));
const make=id=>({id,platform:'x',imageIds:['photo'],title:'',caption:'fixture',hashtags:[],altText:'',status:'draft',scheduledAt:null});
try {
  let plan=planner.buildSeriesPlan(['b','a','c'],rules,monday,[{id:'busy',publishAt:monday,status:'local_scheduled'}],now);
  assert.deepEqual(plain(plan),[{draftId:'b',publishAt:'2030-01-07T18:00:00.000Z'},{draftId:'a',publishAt:'2030-01-09T12:00:00.000Z'},{draftId:'c',publishAt:'2030-01-14T09:00:00.000Z'}]);
  assert.throws(()=>planner.buildSeriesPlan(['a','a'],rules,monday,[],now));
  assert.throws(()=>planner.buildSeriesPlan(['a'],rules,'bad',[],now));
  assert.throws(()=>planner.validateSeriesSlots([{weekday:1,time:'25:00'}]));
  assert.throws(()=>planner.validateSeriesSlots([rules[0],rules[0]]));
  assert.throws(()=>planner.buildSeriesPlan(['a'],rules,monday,[],Date.parse(monday)-299999));
  assert.equal(planner.buildSeriesPlan(['a'],rules,monday,[],Date.parse(monday)-300000)[0].publishAt,monday);
  process.env.TZ='America/New_York';
  plan=planner.buildSeriesPlan(['a','b'],[{weekday:0,time:'02:30'}],'2030-03-09T00:00:00-05:00',[],now);
  assert.equal(plan[0].publishAt,'2030-03-17T06:30:00.000Z','nonexistent DST slot is skipped');
  assert.equal(plan[1].publishAt,'2030-03-24T06:30:00.000Z','local weekly wall clock remains stable');
  process.env.TZ='UTC';
  const series=await service.saveContentSeries({name:' Weekly ',slots:rules});
  assert.equal(series.name,'Weekly');
  await assert.rejects(service.saveContentSeries({name:'Weekly',slots:rules}));
  data.drafts=[make('a'),make('b')];
  const request={seriesId:series.id,draftIds:['b','a'],start:monday};
  plan=service.previewSeriesPlan(request);
  data.drafts.push({...make('conflict'),publishAt:plan[0].publishAt});
  await assert.rejects(service.applySeriesPlan(request,plan,true),/预览已变化/);
  assert.equal(data.drafts[0].seriesId,undefined,'stale preview cannot partially modify drafts');
  data.drafts.pop();plan=service.previewSeriesPlan(request);
  data.drafts[0].imageIds=['missing'];
  await assert.rejects(service.applySeriesPlan(request,plan,true),/素材缺失/);
  assert.ok(data.drafts.every(d=>d.status==='draft'),'whole batch validated before queue activation');
  data.drafts[0].imageIds=['photo'];locked.add('a');
  assert.throws(()=>service.previewSeriesPlan(request),/locked/);locked.clear();
  const beforeFailedWrite=JSON.stringify(data.drafts);
  failWrite=true;await assert.rejects(service.applySeriesPlan(request,plan,true),/disk full/);failWrite=false;
  assert.equal(JSON.stringify(data.drafts),beforeFailedWrite,'rollback also removes newly added optional fields');
  assert.ok(data.drafts.every(d=>!d.seriesId&&d.status==='draft'));
  await service.applySeriesPlan(request,plan,true);
  assert.ok(data.drafts.every(d=>d.seriesId===series.id&&d.status==='local_scheduled'&&d.scheduleMode==='local'));
  locked.add('a');await assert.rejects(service.pauseContentSeries(series.id,true),/locked/);locked.clear();
  await service.pauseContentSeries(series.id,true);assert.equal(service.listContentSeries()[0].paused,true);
  data.drafts[0].publishAt=new Date(Date.now()-10000).toISOString();
  await assert.rejects(service.pauseContentSeries(series.id,false),/重新安排/);
  plan=service.previewSeriesPlan(request);await service.applySeriesPlan(request,plan,true);
  await service.pauseContentSeries(series.id,false);assert.equal(service.listContentSeries()[0].paused,false);
  plan=service.previewSeriesPlan(request);await service.applySeriesPlan(request,plan,false);
  assert.ok(data.drafts.every(d=>d.status==='draft'&&d.scheduleMode===null),'save-only cancels previous local activation');
  const second=await service.saveContentSeries({name:'Other',slots:rules});
  assert.throws(()=>service.previewSeriesPlan({...request,seriesId:second.id}),/其他内容系列/);
  data.drafts[0].browserPublish={state:'uncertain'};
  assert.throws(()=>service.previewSeriesPlan(request),/只能安排/);
  console.log('PASS: weekly order, occupied slots, invalid input, DST, stale previews, atomic preflight, persistence rollback, locks, pause/resume, rescheduling and save-only');
} finally {if(originalTZ===undefined)delete process.env.TZ;else process.env.TZ=originalTZ;}
