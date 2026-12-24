/* 글자 읽는 일꾼: PaddleOCR PP-OCRv5 한국어 모델(Apache-2.0)을 이 기기 안에서 돌린다.
   사진에서 글줄을 찾고(det) → 줄마다 반듯하게 잘라 → 글자를 읽는다(rec). */
let det,rec,dict,ort_;
const boot=async({ort:o,wasm,detUrl,recUrl,ymlUrl,threads=1})=>{
  importScripts(o);ort_=self.ort;ort_.env.wasm.wasmPaths=wasm;ort_.env.wasm.numThreads=threads;ort_.env.logLevel='error';
  const get=async u=>{const r=await fetch(u);if(!r.ok)throw Error(u+' '+r.status);return r},opt={executionProviders:['wasm'],graphOptimizationLevel:'all'};
  const yml=await(await get(ymlUrl)).text(),list=[];let on=false;
  for(const l of yml.split('\n')){if(/^\s*character_dict:/.test(l)){on=true;continue}if(!on)continue;const m=/^\s*- (.*)$/.exec(l.replace(/\r$/,''));if(!m)break;let c=m[1];if(c.length>2&&c[0]==="'"&&c.endsWith("'"))c=c.slice(1,-1).replace(/''/g,"'");else if(c.length>2&&c[0]==='"')c=JSON.parse(c);list.push(c)}
  dict=['',...list,' '];
  det=await ort_.InferenceSession.create(new Uint8Array(await(await get(detUrl)).arrayBuffer()),opt);
  rec=await ort_.InferenceSession.create(new Uint8Array(await(await get(recUrl)).arrayBuffer()),opt);
};
/* 가운데 (cx,cy), 기울기 a, 크기 w×h 영역을 W×H로 옮긴다. 줄일 때는 여러 점을 평균해 획이 깨지지 않게 한다 */
const crop=(im,cx,cy,a,w,h,W,H,put)=>{
  const {data:d,width:iw,height:ih}=im,c=Math.cos(a),s=Math.sin(a),kx=w/W,ky=h/H,nx=Math.max(1,Math.min(4,Math.round(kx))),ny=Math.max(1,Math.min(4,Math.round(ky))),n=1/(nx*ny);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    let r=0,g=0,b=0;
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
      const u=(x+(i+.5)/nx)*kx-w/2,v=(y+(j+.5)/ny)*ky-h/2;
      const X=Math.max(0,Math.min(iw-1.001,cx+u*c-v*s-.5)),Y=Math.max(0,Math.min(ih-1.001,cy+u*s+v*c-.5)),x0=X|0,y0=Y|0,fx=X-x0,fy=Y-y0,p=(y0*iw+x0)*4,q=p+iw*4,A=(1-fx)*(1-fy),B=fx*(1-fy),C=(1-fx)*fy,D=fx*fy;
      r+=d[p]*A+d[p+4]*B+d[q]*C+d[q+4]*D;g+=d[p+1]*A+d[p+5]*B+d[q+1]*C+d[q+5]*D;b+=d[p+2]*A+d[p+6]*B+d[q+2]*C+d[q+6]*D;
    }
    put(y*W+x,r*n,g*n,b*n);
  }
};
const hull=p=>{p.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const half=q=>{const h=[];for(const c of q){while(h.length>1){const a=h[h.length-2],b=h[h.length-1];if((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])<=0)h.pop();else break}h.push(c)}h.pop();return h};return[...half(p),...half([...p].reverse())]};
const box=pts=>{const H=hull(pts);let best=null;for(let i=0;i<H.length;i++){const a=H[i],b=H[(i+1)%H.length],t=Math.atan2(b[1]-a[1],b[0]-a[0]),c=Math.cos(t),s=Math.sin(t);let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;for(const[x,y]of H){const u=x*c+y*s,v=y*c-x*s;if(u<x0)x0=u;if(u>x1)x1=u;if(v<y0)y0=v;if(v>y1)y1=v}
    const w=x1-x0+1,h=y1-y0+1;if(!best||w*h<best.A){const u=(x0+x1)/2,v=(y0+y1)/2;best={A:w*h,cx:u*c-v*s,cy:u*s+v*c,w,h,a:t}}}
  if(!best)return null;let{w,h,a}=best;a=((a+Math.PI/4)%(Math.PI/2)+Math.PI/2)%(Math.PI/2)-Math.PI/4;const t=((best.a-a)/(Math.PI/2)%2+2)%2;if(Math.round(t)===1)[w,h]=[h,w];return{...best,w,h,a}};
const find=async(im,side)=>{
  const k=Math.min(1.5,side/Math.max(im.width,im.height)),W=Math.max(32,Math.round(im.width*k/32)*32),H=Math.max(32,Math.round(im.height*k/32)*32),n=W*H,t=new Float32Array(3*n);
  crop(im,im.width/2,im.height/2,0,im.width,im.height,W,H,(i,r,g,b)=>{t[i]=(b/255-.485)/.229;t[n+i]=(g/255-.456)/.224;t[2*n+i]=(r/255-.406)/.225});
  const out=await det.run({[det.inputNames[0]]:new ort_.Tensor('float32',t,[1,3,H,W])}),P=out[det.outputNames[0]].data,seen=new Uint8Array(n),st=new Int32Array(n),kx=im.width/W,ky=im.height/H,res=[];
  for(let s=0;s<n;s++){
    if(seen[s]||P[s]<=.3)continue;let top=1,sum=0,cnt=0;const edge=[];st[0]=s;seen[s]=1;
    while(top){const i=st[--top],x=i%W,y=(i-x)/W;sum+=P[i];cnt++;let e=false;
      for(let dy=-1;dy<2;dy++)for(let dx=-1;dx<2;dx++){if(!dx&&!dy)continue;const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=W||Y>=H){e=true;continue}const j=Y*W+X;if(P[j]<=.3)e=true;else if(!seen[j]){seen[j]=1;st[top++]=j}}
      if(e)edge.push([x,y])}
    if(cnt<12||sum/cnt<.55)continue;const b=box(edge);if(!b||Math.min(b.w,b.h)<3)continue;
    const g=b.w*b.h*1.6/(2*(b.w+b.h));res.push({cx:(b.cx+.5)*kx,cy:(b.cy+.5)*ky,w:(b.w+2*g)*kx,h:(b.h+2*g)*ky,a:Math.atan2(Math.sin(b.a)*ky,Math.cos(b.a)*kx)});
  }
  return res;
};
const read=async(im,b,turn=0)=>{
  let{w,h,a}=b;if(turn===2)a+=Math.PI;else if(turn||h>w*2.5){[w,h]=[h,w];a-=Math.PI/2*(turn===1?1:turn===3?-1:1)}
  const H=48,cw=Math.max(8,Math.min(3200,Math.round(H*w/h))),W=Math.max(160,Math.ceil(cw/8)*8),n=W*H,t=new Float32Array(3*n);
  crop(im,b.cx,b.cy,a,w,h,cw,H,(i,r,g,bl)=>{const j=(i/cw|0)*W+i%cw;t[j]=bl/127.5-1;t[n+j]=g/127.5-1;t[2*n+j]=r/127.5-1});
  const o=(await rec.run({[rec.inputNames[0]]:new ort_.Tensor('float32',t,[1,3,H,W])}))[rec.outputNames[0]],[,T,C]=o.dims,d=o.data;
  if(C!==dict.length)throw Error('dict '+C+' '+dict.length);
  const ch=[];let last=0;for(let i=0;i<T;i++){let m=0,v=-1;for(let j=0,q=i*C;j<C;j++)if(d[q+j]>v){v=d[q+j];m=j}if(m&&m!==last)ch.push([dict[m],v]);last=m}
  while(ch.length&&ch[0][0]===' ')ch.shift();while(ch.length&&ch[ch.length-1][0]===' ')ch.pop();
  return{...b,text:ch.map(c=>c[0]).join(''),ch,score:ch.length?ch.reduce((s,c)=>s+c[1],0)/ch.length:0};
};
/* 읽은 조각을 사람이 읽는 순서로: 같은 높이는 한 줄, 멀리 떨어진 칸은 탭 */
const doubt=l=>{const low=[];let w='',m=1;for(const[c,v]of[...l.ch,[' ',1]]){if(c===' '){if(w&&m<.75)low.push(w);w='';m=1}else{w+=c;m=Math.min(m,v)}}return low};
const lay=(L,cols)=>{
  if(!L.length)return[];const A=L.map(l=>l.a).sort((x,y)=>x-y)[L.length>>1],c=Math.cos(A),s=Math.sin(A);
  const B=L.map(l=>({...l,x:l.cx*c+l.cy*s,y:l.cy*c-l.cx*s}));
  const rows=G=>{const R=[];for(const l of G.sort((p,q)=>p.y-q.y)){const r=R.find(r=>Math.abs(r.y-l.y)<.5*Math.min(r.h,l.h));if(r){r.i.push(l);r.y=r.i.reduce((z,q)=>z+q.y,0)/r.i.length}else R.push({y:l.y,h:l.h,i:[l]})}
    return R.sort((p,q)=>p.y-q.y).map(r=>{r.i.sort((p,q)=>p.x-q.x);let t='';r.i.forEach((l,i)=>{if(i){const p=r.i[i-1],g=(l.x-l.w/2)-(p.x+p.w/2);t+=g>1.2*Math.min(l.h,p.h)?'\t':' '}t+=l.text});
      const x0=Math.min(...r.i.map(l=>l.x-l.w/2)),x1=Math.max(...r.i.map(l=>l.x+l.w/2)),y0=Math.min(...r.i.map(l=>l.y-l.h/2)),y1=Math.max(...r.i.map(l=>l.y+l.h/2)),X=(x0+x1)/2,Y=(y0+y1)/2;
      return{text:t,low:[...new Set(r.i.flatMap(doubt))],boxes:r.i.map(({cx,cy,w,h,a})=>({cx,cy,w,h,a})),row:{cx:X*c-Y*s,cy:X*s+Y*c,w:x1-x0,h:y1-y0,a:A}}})};
  if(!cols)return rows(B);
  const split=(G,d)=>{if(G.length<4||d>3)return rows(G);const S=[...G].sort((p,q)=>(p.x-p.w/2)-(q.x-q.w/2));let e=-1e9,best=null;const h=G.map(l=>l.h).sort((x,y)=>x-y)[G.length>>1];S.forEach((l,i)=>{const g=l.x-l.w/2-e;if(i>1&&i<S.length-1&&g>.4*h&&(!best||g>best.g))best={g,i};e=Math.max(e,l.x+l.w/2)});return best?[...split(S.slice(0,best.i),d+1),...split(S.slice(best.i),d+1).map((l,i)=>i?l:{...l,gap:true})]:rows(G)};
  return split(B,0);
};
/* 옆으로 눕거나 뒤집힌 사진인지: 긴 글줄 몇 개를 두 방향으로 읽어 더 자신 있는 쪽을 고른다. 시계 방향으로 몇 번 돌릴지 돌려준다 */
const facing=async(im,B)=>{
  const big=B.filter(b=>Math.max(b.w,b.h)>2.5*Math.min(b.w,b.h)).sort((a,b)=>Math.max(b.w,b.h)-Math.max(a.w,a.h)),tall=big.filter(b=>b.h>b.w);
  if(big.length<2)return 0;const side=tall.length>big.length*.6,S=(side?tall:big.filter(b=>b.w>=b.h)).slice(0,4),avg=async t=>{let s=0;for(const b of S){const l=await read(im,b,t);s+=l.score*Math.min(1,l.ch.length/3)}return s/S.length};
  if(side){const a=await avg(1),b=await avg(3);return a>b?1:3}
  const a=await avg(0);if(a>.9)return 0;return await avg(2)>a+.1?2:0;
};
const typical=B=>B.length?B.map(b=>Math.min(b.w,b.h)).sort((a,b)=>a-b)[B.length>>1]:0;
/* 누른 자리의 글씨만: 가장 가까운 조각과, 그 옆에 띄어쓰기 정도로 붙어 있는 조각까지 한 덩어리로 본다 */
const touched=async(im,B,tap,turned)=>{
  let hit=null,d=1e9;for(const b of B){const X=tap.x-b.cx,Y=tap.y-b.cy,c=Math.cos(b.a),s=Math.sin(b.a),u=Math.max(0,Math.abs(X*c+Y*s)-b.w/2),v=Math.max(0,Math.abs(Y*c-X*s)-b.h/2),z=Math.hypot(u,v);if(z<d){d=z;hit=b}}
  if(!hit||d>2*Math.min(hit.w,hit.h))return{lines:[],n:B.length};
  if(!turned){
    if(hit.h>2.5*hit.w){const a=await read(im,hit,1),b=await read(im,hit,3);return{turn:a.score>b.score?1:3}}
    if(hit.w>2*hit.h){const a=await read(im,hit);if(a.score<.75&&(await read(im,hit,2)).score>a.score+.15)return{turn:2}}
  }
  const c=Math.cos(hit.a),s=Math.sin(hit.a),P=B.map(b=>({b,x:b.cx*c+b.cy*s,y:b.cy*c-b.cx*s})),me=P.find(q=>q.b===hit),G=[me];let more=true;
  while(more){more=false;for(const q of P){if(G.includes(q))continue;if(G.some(g=>{const h=Math.min(g.b.h,q.b.h);return Math.abs(g.y-q.y)<.5*h&&Math.max(g.b.h,q.b.h)<1.8*h&&Math.abs(g.x-q.x)-(g.b.w+q.b.w)/2<=1.2*h})){G.push(q);more=true}}}
  const L=[];for(const q of G){const l=await read(im,q.b);if(l.text&&l.score>.4)L.push(l)}
  const R=lay(L,false);if(R.length>1){const all=R.flatMap(r=>r.boxes);R.splice(0,R.length,{...R[0],text:R.map(r=>r.text).join(' '),low:R.flatMap(r=>r.low),boxes:all})}
  return{lines:R,n:B.length};
};
const scan=async({im,side=1280,cols,turned,tap})=>{
  const B=await find(im,side),L=[];
  if(tap)return touched(im,B,tap,turned);
  if(!turned){const t=await facing(im,B);if(t)return{turn:t}}
  for(let i=0;i<B.length;i++){const l=await read(im,B[i]);if(l.text&&l.score>.5)L.push(l);postMessage({progress:(i+1)/B.length})}
  /* 도장, 로고, 선처럼 글자로 착각하기 쉬운 모양을 뺀다. 표 안의 0, 1, - 처럼 크기가 보통이고 또렷한 것은 남긴다 */
  const mid=typical(L),K=L.filter(l=>!(l.ch.length<=2&&((/^[oO0ㅇ○●◯□■◇◆•·.,|ㅣlI1\/\-_~=ㅡ一()\[\]]+$/.test(l.text)&&Math.min(l.w,l.h)>1.7*mid)||(l.h>2.5*mid&&l.score<.9))));L.length=0;L.push(...K);
  return{lines:lay(L,cols),n:B.length};
};
let chain=Promise.resolve();
onmessage=e=>{const{id,boot:b,job,find:f}=e.data;chain=chain.then(async()=>{try{postMessage({id,ok:b?(await boot(b),true):f?(B=>{const m=typical(B);return B.filter(b=>B.length<3||Math.min(b.w,b.h)<2.2*m||Math.max(b.w,b.h)>1.8*Math.min(b.w,b.h))})(await find(f.im,f.side)):await scan(job)})}catch(x){postMessage({id,err:String(x?.message||x)})}})};
