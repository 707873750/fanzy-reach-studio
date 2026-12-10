import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import ts from 'typescript';
import sharp from 'sharp';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),root=await fs.mkdtemp(path.join(os.tmpdir(),'fanzy-edit-'));
const data={images:[],drafts:[],settings:{}},paths={assets:path.join(root,'assets'),thumbnails:path.join(root,'thumbnails'),exports:path.join(root,'exports')};
let failSave=false;
const store={getStore:()=>data,getAppPaths:()=>paths,findImage:id=>data.images.find(a=>a.id===id),findDraft:id=>data.drafts.find(d=>d.id===id),persistStore:async()=>{if(failSave)throw Error('fixture disk failure');},updateDraftRecord:(id,patch)=>Object.assign(store.findDraft(id),patch)};
const cache=new Map();function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file);const exports={};cache.set(file,exports);vm.runInNewContext(ts.transpileModule(fsSync.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,{exports,Buffer,process,console,require:n=>n==='./store'?store:n==='electron'?{}:n.startsWith('.')?load(path.resolve(path.dirname(file),n+'.ts')):require(n)});return exports;}
try {
 await Promise.all(Object.values(paths).map(p=>fs.mkdir(p)));
 const pixels=Buffer.alloc(480*320*3);for(let y=0;y<320;y++)for(let x=0;x<480;x++)pixels[(y*480+x)*3+(x<240?0:2)]=255;
 const input=await sharp(pixels,{raw:{width:480,height:320,channels:3}}).png().toBuffer();const file=path.join(paths.assets,'original.png');await fs.writeFile(file,input);
 data.images.push({id:'original',originalPath:file,thumbnailPath:file,fileName:'original.png',mimeType:'image/png',width:480,height:320,sha256:'original',size:input.length,createdAt:'original'});
 const render=load('src/main/image-render.ts'),edit=load('src/main/image-editor.ts'),empty=load('src/shared/image-edit.ts').emptyImageEdit;
 const options=empty();options.crop={x:.5,y:0,width:.5,height:1};
 const cropped=await render.renderEditedImage(input,options);let metadata=await sharp(cropped).metadata();assert.equal(metadata.width,240);assert.equal(metadata.height,320);
 const pixel=await sharp(cropped).extract({left:0,top:0,width:1,height:1}).raw().toBuffer();assert.deepEqual([...pixel.slice(0,3)],[0,0,255]);
 options.rotation=90;options.crop=empty().crop;metadata=await sharp(await render.renderEditedImage(input,options)).metadata();assert.equal(metadata.width,320);assert.equal(metadata.height,480);
 const oriented=await sharp(input).jpeg().withMetadata({orientation:6}).toBuffer();metadata=await sharp(await render.renderEditedImage(oriented,empty())).metadata();assert.equal(metadata.width,320);assert.equal(metadata.height,480);
 options.rotation=0;options.watermark.text='Brand <tag> & 日本語 한국어';options.watermark.y=.5;
 const marked=await render.renderEditedImage(input,options);assert.notDeepEqual(marked,await render.renderEditedImage(input,empty()));
 for(const invalid of [null,{...empty(),rotation:45},{...empty(),crop:{x:.8,y:0,width:.5,height:1}},{...empty(),crop:{x:0,y:0,width:NaN,height:1}},{...empty(),watermark:{...empty().watermark,text:'x'.repeat(101)}}]) await assert.rejects(render.renderEditedImage(input,invalid),/参数无效/);
 // A varied RGBA fixture exposes block size, stroke continuity and unintended edits outside the brush.
 const rgba=Buffer.alloc(40*32*4);for(let y=0;y<32;y++)for(let x=0;x<40;x++)rgba.set([x*6,y*7,(x+y)*3,80+(x%8)*20],(y*40+x)*4);
 const textured=await sharp(rgba,{raw:{width:40,height:32,channels:4}}).png().toBuffer();
 const stroke={brushSize:8,blockSize:4,points:[{x:.25,y:.5},{x:.75,y:.5}]};
 const mosaicOptions={...empty(),mosaics:[stroke]};
 const painted=await render.renderEditedImage(textured,mosaicOptions),paintedPixels=await sharp(painted).raw().toBuffer();
 const at=(buffer,x,y)=>[...buffer.subarray((y*40+x)*4,(y*40+x)*4+4)];
 assert.deepEqual(at(paintedPixels,12,16),at(paintedPixels,15,19),'one mosaic block has a uniform color');
 assert.notDeepEqual(at(paintedPixels,20,16),at(rgba,20,16),'fast pointer movement paints the full connecting segment');
 assert.deepEqual(at(paintedPixels,7,12),at(rgba,7,12),'round brush excludes corners of its bounding rectangle');
 for(let y=0;y<32;y++)for(let x=0;x<40;x++)if(y<12||y>=20||x<6||x>=34)assert.deepEqual(at(paintedPixels,x,y),at(rgba,x,y),'outside stroke stays unchanged, including alpha');
 const coarsePixels=await sharp(await render.renderEditedImage(textured,{...mosaicOptions,mosaics:[{...stroke,blockSize:12}]})).raw().toBuffer();
 assert.notDeepEqual(coarsePixels,paintedPixels,'block size changes mosaic coarseness');
 const widePixels=await sharp(await render.renderEditedImage(textured,{...mosaicOptions,mosaics:[{...stroke,brushSize:16}]})).raw().toBuffer();
 assert.deepEqual(at(paintedPixels,20,10),at(rgba,20,10));assert.notDeepEqual(at(widePixels,20,10),at(rgba,20,10),'brush size changes coverage independently');
 const dab=await sharp(await render.renderEditedImage(textured,{...mosaicOptions,mosaics:[{...stroke,points:[{x:0,y:0}]}]})).raw().toBuffer();assert.notDeepEqual(at(dab,0,0),at(rgba,0,0),'single click paints at the image edge');
 const cropMosaic=await render.renderEditedImage(textured,{...mosaicOptions,crop:{x:.25,y:.25,width:.5,height:.5}});
 assert.deepEqual(await sharp(cropMosaic).raw().toBuffer(),await sharp(painted).extract({left:10,top:8,width:20,height:16}).raw().toBuffer(),'crop preserves stroke coordinates');
 const legacy=empty();delete legacy.mosaics;assert.deepEqual(await render.renderEditedImage(textured,legacy),await render.renderEditedImage(textured,empty()),'old edits remain supported');
 const gray=await sharp(textured).removeAlpha().toColourspace('b-w').png().toBuffer();
 const grayPainted=await sharp(await render.renderEditedImage(gray,mosaicOptions)).raw().toBuffer();assert.equal(grayPainted.length,40*32*4);assert.equal(grayPainted[(16*40+12)*4],grayPainted[(16*40+12)*4+1],'grayscale sources render correctly');
 for(const mosaics of [null,{},[{...stroke,brushSize:0}],[{...stroke,blockSize:NaN}],[{...stroke,blockSize:2.5}],[{...stroke,points:[]}],[{...stroke,points:[{x:1.1,y:0}]}],Array(101).fill(stroke),[{...stroke,points:Array(1001).fill({x:.5,y:.5})}]])await assert.rejects(render.renderEditedImage(textured,{...empty(),mosaics}),/参数无效/);
 options.mosaics=[stroke];
 const saved=await edit.saveImageEdit('original',options);assert.notEqual(saved.id,'original');assert.equal(saved.editSourceId,'original');assert.equal(saved.originalPath,undefined);assert.deepEqual(await fs.readFile(file),input);assert.equal(data.images.length,2);
 assert.equal(JSON.stringify(saved.editOptions.mosaics),JSON.stringify(options.mosaics),'saved copy retains editable brush strokes');
 assert.deepEqual(await fs.readFile(data.images[0].originalPath),await render.renderEditedImage(input,saved.editOptions),'saved file matches full-resolution preview renderer');
 const draftService=load('src/main/draft-service.ts');
 for(const platform of Object.keys(render.PLATFORM_SIZES)){
   const d={id:'draft-'+platform,platform,imageIds:[saved.id],caption:'Copy',title:'',hashtags:[],altText:'',status:'draft'};data.drafts.push(d);
   const snapshot=JSON.stringify(data.drafts);const preview=await edit.previewPublishImage(saved.id,platform);assert.equal(JSON.stringify(data.drafts),snapshot,'preview cannot mutate drafts');
   const exported=await draftService.prepareDraft(d.id,false);const expected=await render.renderPublishImage(data.images[0].originalPath,platform);
   assert.deepEqual(await fs.readFile(exported.files[0]),expected,'preview and publisher share export rendering');assert.equal(preview.width,480);assert.equal(preview.height,320);
 }
 const d={id:'order',platform:'x',imageIds:['original',saved.id],status:'draft'};data.drafts.push(d);await draftService.updateDraft(d.id,{imageIds:[saved.id,'original']});assert.equal(d.imageIds[0],saved.id);
 await assert.rejects(draftService.updateDraft(d.id,{imageIds:['original','original']}),/顺序/);d.status='local_scheduled';await assert.rejects(draftService.updateDraft(d.id,{imageIds:['original',saved.id]}),/取消/);
 failSave=true;const count=data.images.length,files=await fs.readdir(paths.assets);await assert.rejects(edit.saveImageEdit('original',empty()));assert.equal(data.images.length,count);assert.deepEqual(await fs.readdir(paths.assets),files);
 assert.deepEqual(await fs.readFile(file),input);await assert.rejects(edit.previewImageEdit('missing',empty()));
 console.log('PASS: freehand mosaic, brush/block size, round edges, continuous strokes, alpha and grayscale, crop, saved stroke replay, legacy edits, validation, EXIF, watermark, original preservation, rollback and export parity');
}finally{await fs.rm(root,{recursive:true,force:true});}
