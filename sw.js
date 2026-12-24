/* 오프라인 담당: 저장해 둔 파일을 인터넷 없이 돌려준다. 앱을 고치면 SHELL 번호를 올린다 */
const SHELL='ocr-shell-v8',ENGINE='ocr-engine-v2';
const FILES=['./','index.html','scan.js','ocr.js','manifest.webmanifest','icon-192.png','icon-512.png'];
addEventListener('install',e=>e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>skipWaiting())));
addEventListener('activate',e=>e.waitUntil((async()=>{
  const names=await caches.keys(),old=names.includes('ocr-shell-v1');
  await Promise.all(names.filter(n=>/^ocr-(shell|engine)-/.test(n)&&n!==SHELL&&n!==ENGINE).map(n=>caches.delete(n)));
  await clients.claim();
  if(old)for(const c of await clients.matchAll({type:'window'}))c.navigate(c.url).catch(()=>{});
})()));
/* 이 머리글이 있어야 여러 코어로 빨리 읽을 수 있다 */
const iso=r=>{if(!r||r.type==='opaque'||r.type==='opaqueredirect'||r.status===0)return r;const h=new Headers(r.headers);h.set('Cross-Origin-Opener-Policy','same-origin');h.set('Cross-Origin-Embedder-Policy','require-corp');h.set('Cross-Origin-Resource-Policy','same-origin');return new Response(r.body,{status:r.status,statusText:r.statusText,headers:h})};
addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(registration.scope))return;
  /* 출하 관리에서 연 창(?zy)은 출하 관리와 연결이 끊기지 않게 격리 머리글을 붙이지 않는다 */
  const keep=e.request.mode==='navigate'&&u.searchParams.has('zy'),wrap=r=>keep?r:iso(r);
  e.respondWith((async()=>{
    for(const n of[ENGINE,SHELL]){const r=await (await caches.open(n)).match(e.request,{ignoreSearch:true});if(r)return wrap(r)}
    return wrap(await fetch(e.request));
  })());
});
