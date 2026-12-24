const CACHE="felix-predicas-v4611-pwa2-offline", PREFIX="felix-predicas-";
const SHELL=["./", "./index.html", "./base.js", "./cloud.js", "./offline-core.js", "./offline-ready.js", "./manifest.json", "./manifest.json?v=pwa-2", "./icon-192-v469.png", "./icon-512-v469.png"], REMOTE=["https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js", "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js", "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js"], FIREBASE="https://www.gstatic.com/firebasejs/13.4.0/";
const allowed=u=>REMOTE.includes(u)||u.startsWith(FIREBASE)&&/\.js(?:$|\?)/.test(u);
async function warm(cache,urls=REMOTE,seen=new Set()){
 for(const url of urls){if(seen.has(url))continue;seen.add(url);
  let response=await cache.match(url);if(!response){response=await fetch(url,{mode:'cors',credentials:'omit'});if(!response.ok)throw Error(url);await cache.put(url,response.clone());}
  if(url.startsWith(FIREBASE)){const body=await response.text();const children=[...body.matchAll(/(?:from\s*|import\s*\(?\s*)["']([^"']+\.js)["']/g)].map(m=>new URL(m[1],url).href).filter(allowed);await warm(cache,children,seen);}
 }
}
self.addEventListener('install',event=>event.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(SHELL.map(x=>new Request(new URL(x,self.registration.scope),{cache:"reload"})));try{await warm(c)}catch(e){console.warn('Bibliotecas pendientes',e)}await self.skipWaiting()})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{await Promise.all((await caches.keys()).filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)));await self.clients.claim()})()));
self.addEventListener('message',event=>{if(event.data?.type==='PREPARE_OFFLINE')event.waitUntil((async()=>{try{await warm(await caches.open(CACHE));event.ports[0]?.postMessage({ready:true})}catch(e){event.ports[0]?.postMessage({ready:false})}})())});
self.addEventListener('fetch',event=>{
 const r=event.request;if(r.method!=='GET')return;const url=r.url;
 const local=url.startsWith(new URL("/cronograma-predicas/",self.location.origin).href);
 if(!local&&!allowed(url))return;
 // No cache de solicitudes de autenticación, tokens o API de Firestore.
 event.respondWith((async()=>{const cache=await caches.open(CACHE);
 if(!local){const hit=await cache.match(r);if(hit)return hit;const res=await fetch(r);if(res.ok)await cache.put(r,res.clone());return res}
 // Versiones del shell coherentes; actualizar al instalar un nuevo service worker.
 if(new URL(url).pathname==="/cronograma-predicas/manifest.json"){try{const res=await fetch(r,{cache:"reload"});if(res.ok){await cache.put(r,res.clone());return res}}catch(e){}return await cache.match(r)||Response.error()}
 const hit=await cache.match(r);if(hit)return hit;
 try{const res=await fetch(r);if(res.ok&&SHELL.some(x=>new URL(x,self.registration.scope).href===url))await cache.put(r,res.clone());return res}catch(e){if(r.mode==='navigate')return await cache.match('./index.html')||Response.error();return Response.error()}
 })());
});
