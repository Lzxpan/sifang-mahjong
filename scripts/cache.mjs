import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const files = readdirSync("dist", { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => (f.parentPath + "/" + f.name).replaceAll("\\", "/").replace(/^dist\//, ""))
  .filter((f) => !["server.json", "sw.js"].includes(f));
const ver = createHash("sha256");
for (const f of files) ver.update(readFileSync("dist/" + f));
writeFileSync(
  "dist/sw.js",
  `
const name='sifang-${ver.digest("hex").slice(0, 12)}'
const files=${JSON.stringify(files)}
const local=f=>new URL(f,self.registration.scope).href
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const c=await caches.open(name)
 for(let i=0;i<files.length;i+=12)await c.addAll(files.slice(i,i+12).map(local))
 await self.skipWaiting()
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const n of await caches.keys())if(n!==name&&n.startsWith('sifang-'))await caches.delete(n)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const req=e.request
 if(req.method!=='GET'||!req.url.startsWith(self.registration.scope)||req.url===local('server.json'))return
 const documentPage=['privacy.html','terms.html'].some(f=>new URL(req.url).pathname===new URL(local(f)).pathname)
 const url=req.mode==='navigate'&&!documentPage?local('index.html'):req.url
 e.respondWith((async()=>{
 const res=await (await caches.open(name)).match(url)
 if(!res)return fetch(req)
 const range=req.headers.get('range')?.match(/^bytes=(\\d+)-(\\d*)$/)
 if(!range)return res
 const buf=await res.arrayBuffer(),start=Number(range[1]),end=Math.min(buf.byteLength-1,range[2]?Number(range[2]):Infinity)
 if(start>end)return new Response(null,{status:416})
 return new Response(buf.slice(start,end+1),{status:206,headers:{'Content-Type':res.headers.get('Content-Type'),'Content-Range':'bytes '+start+'-'+end+'/'+buf.byteLength,'Content-Length':end-start+1}})
 })())
})
`,
);
