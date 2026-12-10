import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "./i18n";
export default function VirtualGrid<T extends {id:string}>({items,render}:{items:T[];render:(item:T)=>ReactNode}) {
  const ref=useRef<HTMLDivElement>(null),[width,setWidth]=useState(800),[top,setTop]=useState(0);
  useEffect(()=>{const element=ref.current;if(!element)return;const observer=new ResizeObserver(entries=>setWidth(entries[0].contentRect.width));observer.observe(element);return()=>observer.disconnect();},[items.length>60]);
  useEffect(()=>{setTop(0);if(ref.current)ref.current.scrollTop=0;},[items]);
  if(items.length<=60)return <div className="image-grid">{items.map(render)}</div>;
  const columns=Math.max(1,Math.floor(width/180)),rowHeight=240;
  const rows=Math.ceil(items.length/columns),start=Math.max(0,Math.floor(top/rowHeight)-1),end=Math.min(rows,start+5);
  return <div ref={ref} className="virtual-grid" tabIndex={0} aria-label={t("滚动浏览素材")} onScroll={e=>setTop(e.currentTarget.scrollTop)}>
    <div style={{height:rows*rowHeight,position:"relative"}}>
      <div className="image-grid virtual-grid-items" style={{position:"absolute",top:start*rowHeight,left:0,right:0,gridTemplateColumns:`repeat(${columns},minmax(0,1fr))`,gridAutoRows:rowHeight-14}}>
        {items.slice(start*columns,end*columns).map(render)}
      </div>
    </div>
  </div>;
}
