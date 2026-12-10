import { getStore } from "./store";
export function exportReport() {
  const cell=(value:unknown)=>'"'+String(value??'').replace(/^[=+@\-\t\r]/,"'$&").replace(/"/g,'""')+'"';
  const fields=["id","platform","accountId","status","updatedAt","publishedUrl"] as const;
  return '\uFEFF'+[fields.map(cell).join(','),...getStore().drafts.map(d=>fields.map(key=>cell(d[key])).join(','))].join('\r\n');
}
