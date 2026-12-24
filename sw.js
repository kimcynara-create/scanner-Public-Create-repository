/* 오프라인 담당: 저장해 둔 파일을 인터넷 없이 돌려준다 */
const SHELL='ocr-shell-v1',ENGINE='ocr-engine-v1';
const FILES=['./','index.html','scan.js','manifest.webmanifest','icon-192.png','icon-512.png'];
addEventListener('install',e=>e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>skipWaiting())));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>/^ocr-(shell|engine)-/.test(n)&&n!==SHELL&&n!==ENGINE).map(n=>caches.delete(n)))).then(()=>clients.claim())));
addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(registration.scope))return;
  e.respondWith((async()=>{
    const engine=await (await caches.open(ENGINE)).match(e.request,{ignoreSearch:true});
    if(engine)return engine;
    const shell=await caches.open(SHELL),hit=await shell.match(e.request,{ignoreSearch:true});
    if(!hit)return fetch(e.request);
    /* 저장본을 바로 보여 주고, 인터넷이 되면 새 버전을 받아 다음 실행 때 쓴다 */
    e.waitUntil(fetch(e.request.url,{cache:'no-cache'}).then(r=>r.ok&&!r.redirected&&shell.put(e.request.url,r)).catch(()=>{}));
    return hit;
  })());
});
