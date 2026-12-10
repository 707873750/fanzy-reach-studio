import sharp from "sharp";
import type { Platform } from "../shared/types";
import { MAX_MOSAIC_STROKES, MAX_MOSAIC_POINTS, type ImageEditOptions } from "../shared/image-edit";
export const PLATFORM_SIZES: Record<Platform, { width: number; height: number }> = {
  facebook:{width:2048,height:2048},bluesky:{width:1600,height:1600},instagram:{width:1080,height:1350},
  x:{width:1600,height:900},pinterest:{width:1000,height:1500},tiktok:{width:1080,height:1920}
};
export function renderPublishImage(input: string | Buffer, platform: Platform) {
  const size = PLATFORM_SIZES[platform];
  if (!size) throw new Error("无效的平台");
  return sharp(input).rotate().resize(size.width,size.height,{fit:"inside",withoutEnlargement:true,background:"#ffffff"})
    .flatten({background:"#ffffff"}).jpeg({quality:90,mozjpeg:true}).toBuffer();
}
export function validateImageEdit(value: ImageEditOptions): ImageEditOptions {
  const c=value?.crop, w=value?.watermark;
  const unit=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=1;
  if (!value || ![0,90,180,270].includes(value.rotation) || !c || !w ||
    ![c.x,c.y,c.width,c.height,w.x,w.y,w.opacity].every(unit) || c.width<.01 || c.height<.01 ||
    c.x+c.width>1.000001 || c.y+c.height>1.000001 || typeof w.text!=="string" || w.text.length>100 ||
    /[\x00-\x1f]/.test(w.text) || typeof w.size!=="number" || !Number.isFinite(w.size) || w.size<.01 || w.size>.2 || !/^#[0-9a-f]{6}$/i.test(w.color)) throw new Error("图片编辑参数无效");
  const mosaics=value.mosaics === undefined ? [] : value.mosaics;
  if (!Array.isArray(mosaics) || mosaics.length>MAX_MOSAIC_STROKES || mosaics.some(m=>!m ||
    !Number.isInteger(m.brushSize) || m.brushSize<4 || m.brushSize>500 ||
    !Number.isInteger(m.blockSize) || m.blockSize<2 || m.blockSize>200 ||
    !Array.isArray(m.points) || !m.points.length || m.points.length>MAX_MOSAIC_POINTS ||
    m.points.some(p=>!p || !unit(p.x) || !unit(p.y)))) throw new Error("图片编辑参数无效");
  return {rotation:value.rotation,crop:{...c},watermark:{...w},mosaics:mosaics.map(m=>({...m,points:m.points.map(p=>({...p}))}))};
}
const xml=(text:string)=>text.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
export async function renderEditedImage(input: string | Buffer, options: ImageEditOptions) {
  const value=validateImageEdit(options);
  // Materialize EXIF orientation before an explicit rotation or crop.
  const oriented=await sharp(input,{animated:false,limitInputPixels:60_000_000}).rotate().png().toBuffer();
  const {data,info}=await sharp(oriented).rotate(value.rotation).png().toBuffer({resolveWithObject:true});
  let edited=data;
  if (value.mosaics?.length) {
    const {data:pixels,info:raw}=await sharp(data).toColourspace("srgb").ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const original=Buffer.from(pixels);
    for (const m of value.mosaics) {
      const radius=m.brushSize/2;
      // Rasterize round brush dabs along each segment, preserving pixels outside the stroke.
      const dab=(cx:number,cy:number)=>{
        for(let y=Math.max(0,Math.ceil(cy-radius-.5));y<Math.min(raw.height,Math.ceil(cy+radius-.5));y++){
          const span=Math.sqrt(Math.max(0,radius*radius-(y+.5-cy)**2));
          const end=Math.min(raw.width,Math.floor(cx+span-.5)+1);
          for(let x=Math.max(0,Math.ceil(cx-span-.5));x<end;){
            const bx=Math.floor(x/m.blockSize)*m.blockSize,by=Math.floor(y/m.blockSize)*m.blockSize;
            const sx=Math.min(raw.width-1,bx+Math.floor(m.blockSize/2)),sy=Math.min(raw.height-1,by+Math.floor(m.blockSize/2));
            const offset=(sy*raw.width+sx)*4,right=Math.min(end,bx+m.blockSize);
            pixels.fill(original.subarray(offset,offset+4),(y*raw.width+x)*4,(y*raw.width+right)*4);x=right;
          }
        }
      };
      let previous=m.points[0];dab(previous.x*raw.width,previous.y*raw.height);
      for(const point of m.points.slice(1)){
        const dx=(point.x-previous.x)*raw.width,dy=(point.y-previous.y)*raw.height;
        const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/Math.max(1,radius/3)));
        for(let step=1;step<=steps;step++)dab(previous.x*raw.width+dx*step/steps,previous.y*raw.height+dy*step/steps);
        previous=point;
      }
    }
    edited=await sharp(pixels,{raw:{width:raw.width,height:raw.height,channels:4}}).png().toBuffer();
  }
  const c=value.crop;
  const left=Math.min(info.width-1,Math.round(c.x*info.width)), top=Math.min(info.height-1,Math.round(c.y*info.height));
  const width=Math.max(1,Math.min(info.width-left,Math.round(c.width*info.width))), height=Math.max(1,Math.min(info.height-top,Math.round(c.height*info.height)));
  const cropped=await sharp(edited).extract({left,top,width,height}).png().toBuffer();
  const w=value.watermark;
  if (!w.text.trim()) return cropped;
  const svg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><text x="${w.x*width}" y="${w.y*height}" text-anchor="middle" dominant-baseline="central" font-family="sans-serif" font-size="${Math.max(1,w.size*width)}" fill="${w.color}" opacity="${w.opacity}">${xml(w.text)}</text></svg>`);
  return sharp(cropped).composite([{input:svg}]).png().toBuffer();
}
