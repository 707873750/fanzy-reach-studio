import { cropHit, dragCrop, type CropDrag } from "../../shared/crop-drag";
import { useEffect, useRef, useState } from "react";
import type { ImageAsset } from "../../shared/types";
import { emptyImageEdit, MAX_MOSAIC_STROKES, MAX_MOSAIC_POINTS, type MosaicStroke, type ImageEditOptions, type ImagePreview } from "../../shared/image-edit";
import { translateMessage, t, useLanguage } from "./i18n";
const errorText=(error:unknown)=>String(error).replace(/^Error: /,"").replace(/^Error invoking remote method [^:]+: (?:Error: )?/,"");
export default function ImageEditor({image,images,onClose,onSaved}:{image:ImageAsset;images:ImageAsset[];onClose:()=>void;onSaved:(image:ImageAsset)=>Promise<void>}) {
  useLanguage();
  const source=images.find(a=>a.id===image.editSourceId);
  const sourceId=source?.id||image.id;
  const [options,setOptions]=useState<ImageEditOptions>(()=>source&&image.editOptions?structuredClone(image.editOptions):emptyImageEdit());
  const [base,setBase]=useState<ImagePreview>(), [result,setResult]=useState<ImagePreview>();
  const [error,setError]=useState(""),[saving,setSaving]=useState(false),[pending,setPending]=useState(true),[ratio,setRatio]=useState(0);
  const [showResult,setShowResult]=useState(false),[viewportSize,setViewportSize]=useState({width:600,height:500});
  const [mosaicMode,setMosaicMode]=useState(false),[brushSize,setBrushSize]=useState(60),[blockSize,setBlockSize]=useState(24);
  const mosaics=options.mosaics||[];
  const drawing=useRef<MosaicStroke|null>(null),pointer=useRef<{x:number;y:number}|null>(null);
  const viewport=useRef<HTMLDivElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null), bitmap=useRef<HTMLImageElement | undefined>(undefined), dragging=useRef<CropDrag|null>(null);
  const latest=useRef(options);latest.current=options;
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const node=viewport.current;if(!node)return;const observer=new ResizeObserver(([entry])=>setViewportSize({width:entry.contentRect.width,height:entry.contentRect.height}));observer.observe(node);return()=>observer.disconnect();},[]);
  useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close();},[]);
  useEffect(()=>{let active=true;setBase(undefined);const value=emptyImageEdit();value.rotation=options.rotation;
    window.reach.previewImageEdit(sourceId,value).then(data=>{if(active)setBase(data);}).catch(e=>{if(active)setError(errorText(e));});return()=>{active=false;};
  },[sourceId,options.rotation]);
  useEffect(()=>{let active=true;setPending(true);setError("");const timer=setTimeout(()=>{
    window.reach.previewImageEdit(sourceId,options).then(data=>{if(active){setResult(data);setPending(false);}}).catch(e=>{if(active){setError(errorText(e));setPending(false);}});
  },250);return()=>{active=false;clearTimeout(timer);};},[sourceId,options]);
  function draw() {
    const node=canvas.current,img=bitmap.current;if(!node||!img)return;
    const ctx=node.getContext("2d")!;ctx.clearRect(0,0,node.width,node.height);ctx.drawImage(img,0,0,node.width,node.height);
    // Immediate brush feedback; the result tab and saved file use full-resolution rendering.
    const strokes=[...(latest.current.mosaics||[]),...(drawing.current?[drawing.current]:[])];
    if(base&&strokes.length){
      const layer=document.createElement("canvas");layer.width=node.width;layer.height=node.height;
      const mask=layer.getContext("2d")!,patterns=new Map<number,HTMLCanvasElement>();
      for(const stroke of strokes){
        let pattern=patterns.get(stroke.blockSize);
        if(!pattern){
          const small=document.createElement("canvas");small.width=Math.max(1,Math.min(node.width,Math.ceil(base.width/stroke.blockSize)));small.height=Math.max(1,Math.min(node.height,Math.ceil(base.height/stroke.blockSize)));
          const sample=small.getContext("2d")!;sample.imageSmoothingEnabled=false;sample.drawImage(img,0,0,small.width,small.height);
          pattern=small;patterns.set(stroke.blockSize,small);
        }
        mask.clearRect(0,0,layer.width,layer.height);mask.globalCompositeOperation="source-over";mask.strokeStyle="#fff";mask.fillStyle="#fff";
        mask.lineWidth=stroke.brushSize*node.width/base.width;mask.lineCap="round";mask.lineJoin="round";mask.beginPath();
        const first=stroke.points[0];mask.moveTo(first.x*node.width,first.y*node.height);
        if(stroke.points.length===1){mask.arc(first.x*node.width,first.y*node.height,mask.lineWidth/2,0,Math.PI*2);mask.fill();}
        else {for(const point of stroke.points.slice(1))mask.lineTo(point.x*node.width,point.y*node.height);mask.stroke();}
        mask.globalCompositeOperation="source-in";mask.imageSmoothingEnabled=false;mask.drawImage(pattern,0,0,node.width,node.height);
        ctx.drawImage(layer,0,0);
      }
    }
    if(mosaicMode){
      if(pointer.current&&base){ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.beginPath();ctx.arc(pointer.current.x*node.width,pointer.current.y*node.height,brushSize*node.width/base.width/2,0,Math.PI*2);ctx.stroke();}
      return;
    }
    const c=latest.current.crop,x=c.x*node.width,y=c.y*node.height,w=c.width*node.width,h=c.height*node.height;
    ctx.fillStyle="rgba(0,0,0,.6)";ctx.beginPath();ctx.rect(0,0,node.width,node.height);ctx.rect(x,y,w,h);ctx.fill("evenodd");
    ctx.strokeStyle="#b5a4ff";ctx.lineWidth=2;ctx.strokeRect(x+1,y+1,w-2,h-2);
    if(!ratio){
      const bounds=node.getBoundingClientRect(),sx=8*node.width/(bounds.width||node.width),sy=8*node.height/(bounds.height||node.height);
      ctx.fillStyle="#ffffff";for(const [hx,hy] of [[x,y],[x+w/2,y],[x+w,y],[x,y+h/2],[x+w,y+h/2],[x,y+h],[x+w/2,y+h],[x+w,y+h]])ctx.fillRect(hx-sx/2,hy-sy/2,sx,sy);
    }
    ctx.strokeStyle="rgba(255,255,255,.4)";ctx.lineWidth=1;for(let i=1;i<3;i++){ctx.beginPath();ctx.moveTo(x+w*i/3,y);ctx.lineTo(x+w*i/3,y+h);ctx.moveTo(x,y+h*i/3);ctx.lineTo(x+w,y+h*i/3);ctx.stroke();}
  }
  useEffect(()=>{if(!base)return;let active=true;const img=new Image();img.onload=()=>{if(!active)return;bitmap.current=img;draw();};img.src=base.dataUrl;return()=>{active=false;};},[base]);
  useEffect(()=>{draw();},[options,base,ratio,viewportSize,showResult,mosaicMode,brushSize]);
  function finishStroke(){
    const stroke=drawing.current;drawing.current=null;
    if(stroke)setOptions(o=>({...o,mosaics:[...(o.mosaics||[]),stroke]}));
  }
  function undoMosaic(){
    if(saving)return;
    if(drawing.current){drawing.current=null;draw();return;}
    setOptions(o=>({...o,mosaics:(o.mosaics||[]).slice(0,-1)}));
  }
  function extendStroke(x:number,y:number,force=false){
    const stroke=drawing.current;if(!stroke||!base||stroke.points.length>=MAX_MOSAIC_POINTS)return;
    const last=stroke.points[stroke.points.length-1];
    if(force||Math.hypot((x-last.x)*base.width,(y-last.y)*base.height)>=Math.max(1,stroke.brushSize/6))stroke.points.push({x,y});
  }
  function crop(width:number,height:number) {setOptions(o=>({...o,crop:{x:Math.min(o.crop.x,1-width),y:Math.min(o.crop.y,1-height),width,height}}));}
  function selectRatio(value:number) {setRatio(value);if(!base||!value)return;const relative=value/(base.width/base.height);crop(Math.min(1,relative),Math.min(1,1/relative));}
  function resize(width:number) {if(ratio&&base){const height=width*(base.width/base.height)/ratio;if(height>1){crop(ratio/(base.width/base.height),1);}else crop(width,height);}else crop(width,options.crop.height);}
  const range=(label:string,value:number,min:number,max:number,change:(n:number)=>void)=><label className="edit-range">{t(label)}<input type="range" min={min} max={max} step={.01} value={value} onChange={e=>change(Number(e.target.value))}/><output>{Math.round(value*100)}%</output></label>;
  const watermark=(patch:Partial<ImageEditOptions["watermark"]>)=>setOptions(o=>({...o,watermark:{...o.watermark,...patch}}));
  return <dialog ref={dialog} className="image-editor-dialog" onKeyDown={e=>{
    if(!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=="z"||e.shiftKey||e.altKey||e.repeat||e.nativeEvent.isComposing)return;
    const target=e.target;
    if(target instanceof HTMLElement&&(target.isContentEditable||target.closest('textarea, input:not([type="range"]):not([type="color"]):not([type="checkbox"]):not([type="radio"])')))return;
    if(saving||dragging.current||(!drawing.current&&!mosaics.length))return;
    e.preventDefault();e.stopPropagation();undoMosaic();
  }} onCancel={e=>{e.preventDefault();if(!saving)onClose();}} aria-labelledby="image-editor-heading"><div className="image-editor">
    <header><div><h2 id="image-editor-heading">{t("图片编辑")}</h2><p>{image.fileName}</p></div><button className="button secondary" disabled={saving} onClick={onClose}>{t("关闭")}</button></header>
    <p className="muted">{t("原图保持不变，保存为新的素材副本。动图仅编辑第一帧。")}</p>
    <div className="image-editor-layout"><section className="edit-stage"><div className="edit-stage-toolbar"><div className="edit-view-tabs"><button className={!showResult&&!mosaicMode?"active":""} aria-pressed={!showResult&&!mosaicMode} onClick={()=>{setShowResult(false);setMosaicMode(false);}}>{t("裁剪区域")}</button><button className={!showResult&&mosaicMode?"active":""} aria-pressed={!showResult&&mosaicMode} onClick={()=>{setShowResult(false);setMosaicMode(true);}}>{t("马赛克")}</button><button className={showResult?"active":""} aria-pressed={showResult} onClick={()=>setShowResult(true)}>{t("编辑效果")}</button></div><span>{result?`${result.width} × ${result.height}`:""}</span></div><p className="muted">{mosaicMode&&!showResult?t("按住鼠标自由涂抹马赛克，可分别调整画笔大小和颗粒粗细。"):ratio?t("拖动裁剪框调整位置，也可使用下方滑块。"):t("拖动整图或框外重新框选；拖动框内移动，拖动边角缩放。")}</p>
      <div className="crop-viewport" ref={viewport}>
      {base?<canvas tabIndex={0} hidden={showResult} style={{width:Math.min(viewportSize.width,viewportSize.height*base.width/base.height),height:Math.min(viewportSize.height,viewportSize.width*base.height/base.width)}} ref={canvas} width={Math.round(Math.min(1600,1600*base.width/base.height))} height={Math.round(Math.min(1600,1600*base.height/base.width))} aria-label={t(mosaicMode?"自由涂抹马赛克":"拖动裁剪区域")} onPointerDown={e=>{if(saving||e.button!==0)return;e.preventDefault();e.currentTarget.focus({preventScroll:true});const r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
        if(mosaicMode){
          if(mosaics.length>=MAX_MOSAIC_STROKES)return;
          drawing.current={brushSize,blockSize,points:[{x,y}]};pointer.current={x,y};draw();e.currentTarget.setPointerCapture(e.pointerId);return;
        }
        dragging.current={mode:cropHit(options.crop,x,y,10/r.width,10/r.height,!ratio),x,y,crop:{...options.crop}};e.currentTarget.setPointerCapture(e.pointerId);
      }} onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect(),x=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y=Math.max(0,Math.min(1,(e.clientY-r.top)/r.height));
        if(mosaicMode){pointer.current={x,y};extendStroke(x,y);e.currentTarget.style.cursor="crosshair";draw();return;}
        if(dragging.current){const crop=dragCrop(dragging.current,x,y);setOptions(o=>({...o,crop}));return;}
        const mode=cropHit(options.crop,x,y,10/r.width,10/r.height,!ratio);e.currentTarget.style.cursor=mode==="draw"?"crosshair":mode==="move"?"grab":`${mode}-resize`;
      }} onPointerUp={e=>{const r=e.currentTarget.getBoundingClientRect();extendStroke(Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height)),true);finishStroke();dragging.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}} onPointerLeave={()=>{pointer.current=null;draw();}} onPointerCancel={()=>{finishStroke();dragging.current=null;}} onLostPointerCapture={()=>{finishStroke();dragging.current=null;}}/>:<p>{t("正在生成预览…")}</p>}
      {result&&<img hidden={!showResult} className={pending?"preview-pending":""} src={result.dataUrl} alt={t("编辑效果")}/>}</div><p className="edit-preview-status" role="status">{pending?t("正在生成预览…"):t("原图保持不变")}</p>
    </section><fieldset disabled={saving||!base} className="edit-controls"><label>{t("裁剪比例")}<select value={ratio} onChange={e=>selectRatio(Number(e.target.value))}><option value={0}>{t("自由裁剪")}</option><option value={1}>1:1</option><option value={.8}>4:5</option><option value={9/16}>9:16</option><option value={16/9}>16:9</option></select></label>
    <button className="button secondary" onClick={()=>{setRatio(0);setOptions(o=>({...o,rotation:((o.rotation+90)%360) as ImageEditOptions["rotation"],crop:emptyImageEdit().crop,mosaics:(o.mosaics||[]).map(m=>({...m,points:m.points.map(p=>({x:1-p.y,y:p.x}))}))}));}}>{t("顺时针旋转 90°")}</button>
    <details className="edit-section"><summary>{t("精细调整")}</summary><div>
    {range("裁剪宽度",options.crop.width,.01,1,resize)}{!ratio&&range("裁剪高度",options.crop.height,.01,1,h=>crop(options.crop.width,h))}
    {range("水平位置",options.crop.x,0,1-options.crop.width,x=>setOptions(o=>({...o,crop:{...o.crop,x}})))}
    {range("垂直位置",options.crop.y,0,1-options.crop.height,y=>setOptions(o=>({...o,crop:{...o.crop,y}})))}
    </div></details><details className="edit-section"><summary>{t("文字水印")}</summary><div><label>{t("水印文字")}<input maxLength={100} value={options.watermark.text} onChange={e=>watermark({text:e.target.value})} placeholder={t("留空不添加水印")}/></label>
    <label>{t("文字颜色")}<input type="color" value={options.watermark.color} onChange={e=>watermark({color:e.target.value})}/></label>
    {range("文字大小",options.watermark.size,.01,.2,size=>watermark({size}))}{range("水印不透明度",options.watermark.opacity,0,1,opacity=>watermark({opacity}))}
    {range("水印水平位置",options.watermark.x,0,1,x=>watermark({x}))}{range("水印垂直位置",options.watermark.y,0,1,y=>watermark({y}))}
    <p className="muted">{t("请检查水印是否超出边缘，预览显示最终裁剪效果。")}</p></div></details>
    <section className="edit-section mosaic-controls"><h3>{t("马赛克")}</h3><button className="button secondary" aria-pressed={mosaicMode&&!showResult} onClick={()=>{setMosaicMode(true);setShowResult(false);}}>{t("涂抹马赛克")}</button>
    <label className="edit-range">{t("画笔大小")}<input type="range" min={4} max={500} step={1} value={brushSize} onChange={e=>setBrushSize(Number(e.target.value))}/><output>{t("{0} 像素",[brushSize])}</output></label>
    <label className="edit-range">{t("马赛克颗粒粗细")}<input type="range" min={2} max={200} step={1} value={blockSize} onChange={e=>setBlockSize(Number(e.target.value))}/><output>{t("{0} 像素",[blockSize])}</output></label>
    <p className="muted">{t("画笔和颗粒大小应用于接下来的笔画。")}</p>
    <button className="button secondary" disabled={!mosaics.length} title="Ctrl+Z / ⌘Z" aria-keyshortcuts="Control+Z Meta+Z" onClick={undoMosaic}>{t("撤销上一笔")}</button>
    <button className="button secondary" disabled={!mosaics.length} onClick={()=>setOptions(o=>({...o,mosaics:[]}))}>{t("清空马赛克")}</button>
    {mosaics.length>=MAX_MOSAIC_STROKES&&<p role="status">{t("已达 100 笔，请撤销部分笔画或清空后重新涂抹。")}</p>}
    </section>
    <button className="button secondary" onClick={()=>{setOptions(emptyImageEdit());setRatio(0);}}>{t("重置编辑")}</button>
    </fieldset></div><p role="alert" className="edit-error">{translateMessage(error)}</p><footer><button className="button primary" disabled={saving||pending||!result||!!error} onClick={async()=>{setSaving(true);setError("");try{const saved=await window.reach.saveImageEdit(sourceId,options);await onSaved(saved);}catch(e){setError(errorText(e));}finally{setSaving(false);}}}>{saving?t("正在保存副本…"):t("保存为新素材")}</button></footer>
  </div></dialog>;
}
