/* 사진 보정: 문서 모서리 찾기 → 반듯하게 펴기 → 그림자 지우기. 외부 라이브러리 없음. */
const Scan={
  gray(cv){
    const {width:w,height:h}=cv,p=cv.getContext('2d').getImageData(0,0,w,h).data,d=new Uint8Array(w*h);
    for(let i=0,j=0;i<d.length;i++,j+=4)d[i]=(p[j]*77+p[j+1]*150+p[j+2]*29)>>8;
    return{w,h,d};
  },
  /* 상자 흐림 (반지름 r) */
  blur({w,h,d},r){
    const run=(s,o,n,m,a,b)=>{for(let y=0;y<m;y++){let t=0,c=0;const at=i=>s[y*b+i*a];
      for(let i=0;i<Math.min(r,n);i++){t+=at(i);c++}
      for(let i=0;i<n;i++){if(i+r<n){t+=at(i+r);c++}if(i-r-1>=0){t-=at(i-r-1);c--}o[y*b+i*a]=t/c}}};
    const a=new Float32Array(w*h),b=new Float32Array(w*h);run(d,a,w,h,1,w);run(a,b,h,w,w,1);return{w,h,d:b};
  },
  /* 종이의 네 변을 하나씩 찾는다: 선 안쪽이 바깥쪽보다 꾸준히 밝은 직선을 고른다.
     전체 밝기가 아니라 바로 옆끼리 비교하므로 그림자가 져도 된다. 못 찾은 변은 사진 끝으로 두고, 모두 못 찾으면 null */
  corners(cv){
    const k=260/Math.max(cv.width,cv.height),c=document.createElement('canvas');
    c.width=Math.max(8,Math.round(cv.width*k));c.height=Math.max(8,Math.round(cv.height*k));
    const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';x.drawImage(cv,0,0,c.width,c.height);
    const {w,h,d}=this.blur(this.gray(c),1),L=d.map(v=>Math.log(v+12)),O=3;
    /* side: 0 위, 1 오른쪽, 2 아래, 3 왼쪽. u는 변을 따라, v는 가장자리에서 안쪽으로 잰 거리 */
    const at=(side,u,v)=>side===0?L[v*w+u]:side===2?L[(h-1-v)*w+u]:side===3?L[u*w+v]:L[u*w+w-1-v];
    const line=side=>{
      const n=side%2?h:w,m=side%2?w:h,S=36,us=[...Array(S)].map((_,i)=>Math.round((.12+.76*i/(S-1))*(n-1))),max=Math.floor(m*.45),tilt=Math.round(n*.27);let best={s:0};
      for(let a=O;a<max;a++)for(let b=Math.max(O,a-tilt);b<Math.min(max,a+tilt);b++){
        let sum=0,hit=0;for(const u of us){const v=Math.round(a+(b-a)*u/(n-1)),i=at(side,u,v+O),z=i-at(side,u,v-O),e=at(side,u,v+1)-at(side,u,v-1);sum+=Math.max(-.4,Math.min(.4,z))+Math.max(0,Math.min(.6,e))*.5;
          /* 바깥이 끝까지 어두워야 종이 끝이다. 글줄이라면 그 너머가 다시 하얗다 */
          if(z>.07&&i-at(side,u,v>>1)>.05&&i-at(side,u,v>>2)>.05&&i-at(side,u,Math.max(0,v-3*O))>.05)hit++}
        const s=sum/S*(hit/S);if(s>best.s)best={s,a,b,hit:hit/S};
      }
      const f=best.s>.07&&best.hit>.7,a=f?best.a:0,b=f?best.b:0,y=v=>side===2?h-1-v:side===1?w-1-v:v;
      return{f,p:side%2?[[y(a),0],[y(b),h-1]]:[[0,y(a)],[w-1,y(b)]]};
    };
    const l=[0,1,2,3].map(line);if(!l.some(v=>v.f))return null;
    const X=([[a,b],[c,e]],[[f,g],[i,j]])=>{const D=(a-c)*(g-j)-(b-e)*(f-i),p=a*e-b*c,q=f*j-g*i;return[(p*(f-i)-(a-c)*q)/D,(p*(g-j)-(b-e)*q)/D]};
    const q=[X(l[0].p,l[3].p),X(l[0].p,l[1].p),X(l[2].p,l[1].p),X(l[2].p,l[3].p)].map(([x,y])=>[Math.min(1,Math.max(0,x/(w-1))),Math.min(1,Math.max(0,y/(h-1)))]);
    q.sides=l.filter(v=>v.f).length;return q.flat().every(Number.isFinite)&&this.ok(q)?q:null;
  },
  ok(q){let s=0;for(let i=0;i<4;i++){const a=q[i],b=q[(i+1)%4],c=q[(i+2)%4],z=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);if(!z)return false;if(s&&Math.sign(z)!==s)return false;s=Math.sign(z)}return true},
  /* 네 점을 직사각형으로 펴기 */
  warp(g,q){
    const P=q.map(p=>[p[0]*(g.w-1),p[1]*(g.h-1)]),L=(a,b)=>Math.hypot(P[a][0]-P[b][0],P[a][1]-P[b][1]);
    let W=Math.max(L(0,1),L(3,2)),H=Math.max(L(0,3),L(1,2));const k=Math.min(1,2600/Math.max(W,H));W=Math.max(16,Math.round(W*k));H=Math.max(16,Math.round(H*k));
    const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=P,dx1=x1-x2,dx2=x3-x2,sx=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,sy=y0-y1+y2-y3,D=dx1*dy2-dx2*dy1;
    const G=(sx*dy2-dx2*sy)/D,I=(dx1*sy-sx*dy1)/D,a=x1-x0+G*x1,b=x3-x0+I*x3,d=y1-y0+G*y1,e=y3-y0+I*y3,o=new Uint8Array(W*H),s=g.d,w=g.w;
    for(let y=0;y<H;y++){const v=y/(H-1);for(let x=0;x<W;x++){
      const u=x/(W-1),z=G*u+I*v+1,X=Math.min(g.w-1.001,Math.max(0,(a*u+b*v+x0)/z)),Y=Math.min(g.h-1.001,Math.max(0,(d*u+e*v+y0)/z)),i=X|0,j=Y|0,f=X-i,t=Y-j,n=j*w+i;
      o[y*W+x]=(s[n]*(1-f)+s[n+1]*f)*(1-t)+(s[n+w]*(1-f)+s[n+w+1]*f)*t+.5}}
    return{w:W,h:H,d:o};
  },
  invert(g){return{...g,d:g.d.map(v=>255-v)}},
  /* 종이 밝기를 추정해 나누기: 그림자와 얼룩진 조명이 사라진다 */
  flatten({w,h,d}){
    const B=8,W=Math.ceil(w/B),H=Math.ceil(h/B),m=new Float32Array(W*H);
    for(let y=0;y<h;y++){const r=(y/B|0)*W;for(let x=0;x<w;x++){const i=r+(x/B|0),v=d[y*w+x];if(v>m[i])m[i]=v}}
    const m2=new Float32Array(W*H);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){let v=0;for(let j=-1;j<2;j++)for(let i=-1;i<2;i++){const X=x+i,Y=y+j;if(X>=0&&Y>=0&&X<W&&Y<H&&m[Y*W+X]>v)v=m[Y*W+X]}m2[y*W+x]=v}
    const WHITE=280;/* 255보다 크게: 종이의 옅은 얼룩을 흰색으로 민다 */
    const b=this.blur({w:W,h:H,d:m2},3).d,o=new Uint8Array(w*h);
    for(let y=0;y<h;y++){const fy=Math.min(H-1,Math.max(0,(y+.5)/B-.5)),j=fy|0,t=fy-j,j2=Math.min(H-1,j+1)*W,j1=j*W;
      for(let x=0;x<w;x++){const fx=Math.min(W-1,Math.max(0,(x+.5)/B-.5)),i=fx|0,f=fx-i,i2=Math.min(W-1,i+1);
        const g=(b[j1+i]*(1-f)+b[j1+i2]*f)*(1-t)+(b[j2+i]*(1-f)+b[j2+i2]*f)*t;o[y*w+x]=Math.min(255,d[y*w+x]/Math.max(12,g)*WHITE)}}
    return{w,h,d:o};
  },
  /* 종이 가장자리 그늘을 없애고 흰 여백을 둘러 준다 */
  toCanvas({w,h,d},cut,pad){
    const c=document.createElement('canvas');c.width=w-2*cut+2*pad;c.height=h-2*cut+2*pad;
    const x=c.getContext('2d'),im=x.createImageData(w,h);
    for(let i=0,j=0;i<d.length;i++,j+=4){im.data[j]=im.data[j+1]=im.data[j+2]=d[i];im.data[j+3]=255}
    x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.putImageData(im,pad-cut,pad-cut,cut,cut,w-2*cut,h-2*cut);return c;
  },
  sharp({w,h,d}){/* 8x8 구역 중 가장 또렷한 곳의 윤곽 세기 */
    const N=8,S=new Float64Array(64),C=new Float64Array(64);
    for(let y=1;y<h-1;y+=2)for(let x=1;x<w-1;x+=2){const i=y*w+x,v=4*d[i]-d[i-1]-d[i+1]-d[i-w]-d[i+w],z=(y*N/h|0)*N+(x*N/w|0);S[z]+=v*v;C[z]++}
    return Math.max(...S.map((v,i)=>v/Math.max(1,C[i])));
  },
  prepare(cv,q,inv){let g=this.warp(this.gray(cv),q);if(inv)g=this.invert(g);const cut=Math.round(Math.min(g.w,g.h)*.008);const c=this.toCanvas(this.flatten(g),cut,20);/* 사진 위 한 점(0~1)이 보정된 그림에서 어디인지 */c.at=({x,y})=>({x:x*(g.w-1)-cut+20,y:y*(g.h-1)-cut+20});return c}
};
