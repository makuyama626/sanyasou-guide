'use strict';
const $=s=>document.querySelector(s), el=(t,p={},...c)=>{const e=document.createElement(t);for(const k in p)k in e?e[k]=p[k]:e.setAttribute(k,p[k]);e.append(...c.filter(x=>x!=null));return e};
const COLORS=[['白','#fff'],['黄','#f5cf1d'],['赤・ピンク','#e0598b'],['青・紫','#6f62c4'],['緑・茶','#7d8a3c']];
const TREE=ME==='kinotecho',W=MY.w;
const PLACES=TREE?['街路','学校','公園','寺社','住宅','里山','その他']:['道端・空き地','草むら・土手','田畑のあぜ','林・森','山地','高い山','水辺・湿地','海辺','岩場'];
const TYPES=['落葉樹','常緑樹','針葉樹','つる'];
const when=p=>'花 '+p.mtxt;
let db,set=null,rec={},st={q:'',m:0,c:'',p:'',r:'',y:''},urls=[],scrollY0=0;

/* 保存場所（iPhone本体のIndexedDB） */
const open_=()=>new Promise((ok,ng)=>{const r=indexedDB.open(ME,1);r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('img');r.result.createObjectStore('rec')};r.onsuccess=()=>ok(r.result);r.onerror=()=>ng(r.error)});
const get=(s,k)=>new Promise((ok,ng)=>{const r=db.transaction(s).objectStore(s).get(k);r.onsuccess=()=>ok(r.result);r.onerror=()=>ng(r.error)});
const tx=(stores,fn)=>new Promise((ok,ng)=>{const t=db.transaction(stores,'readwrite');t.oncomplete=()=>ok();t.onerror=t.onabort=()=>ng(t.error||new Error('保存できませんでした'));fn(t)});
const allRec=()=>new Promise((ok,ng)=>{const o={},r=db.transaction('rec').objectStore('rec').openCursor();r.onsuccess=()=>{const c=r.result;if(c){o[c.key]=c.value;c.continue()}else ok(o)};r.onerror=()=>ng(r.error)});

const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[ぁ-ゖ]/g,c=>String.fromCharCode(c.charCodeAt(0)+96)).replace(/[\s・、（）()]/g,'');
let tt;const toast=m=>{const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(tt);tt=setTimeout(()=>t.hidden=true,3500)};
const clearUrls=()=>{urls.forEach(URL.revokeObjectURL);urls=[]};
async function img(key,alt){const i=el('img',{alt});const [,,w,h]=set.images[key];i.width=w;i.height=h;const b=await get('img',key);if(b){const u=URL.createObjectURL(new Blob([b],{type:'image/jpeg'}));urls.push(u);i.src=u}return i}

/* データファイルの読み込み */
async function importFile(f){
 // ZIP（無圧縮）で届いたときは、中のデータの始まりまで飛ばす
 const top=String.fromCharCode(...new Uint8Array(await f.slice(0,1024).arrayBuffer())),at=top.startsWith('PK')?top.indexOf(MY.magic):0;if(at>0)f=f.slice(at);
 const head=new Uint8Array(await f.slice(0,12).arrayBuffer());
 const magic=String.fromCharCode(...head.slice(0,8));
 if(magic!==MY.magic){
  if(wrongBook(top))throw new Error(wrongBook(top));
  let j=null;try{if(f.size<2e7)j=JSON.parse(await f.text())}catch(e){}
  if(j&&j.kind===ME+'-record'&&j.rec)return importRec(j.rec);
  throw new Error(`このアプリのファイルではありません。「${MY.zip}」を選んでください。`);
 }
 const n=new DataView(head.buffer).getUint32(8,true), meta=JSON.parse(await f.slice(12,12+n).text()), o=12+n;
 const keys=Object.keys(meta.images), last=Math.max(...keys.map(k=>meta.images[k][0]+meta.images[k][1]));
 if(f.size<o+last)throw new Error('ファイルが途中で切れています。もう一度iPhoneへ送り直してください。');
 for(let i=0;i<keys.length;i+=20){
  const part=await Promise.all(keys.slice(i,i+20).map(async k=>[k,await f.slice(o+meta.images[k][0],o+meta.images[k][0]+meta.images[k][1]).arrayBuffer()]));
  await tx(['img'],t=>part.forEach(([k,b])=>t.objectStore('img').put(b,k)));
  toast(`保存しています… ${Math.min(i+20,keys.length)}／${keys.length}枚　この画面のままお待ちください`);
 }
 // 前のデータの使わなくなった画像を消してから、新しい目次に切り替える
 await tx(['meta','img'],t=>{t.objectStore('meta').put(meta,'set');const r=t.objectStore('img').openKeyCursor();r.onsuccess=()=>{const c=r.result;if(!c)return;if(!meta.images[c.key])t.objectStore('img').delete(c.key);c.continue()}});
 set=meta;try{await navigator.storage?.persist?.()}catch(e){}
 resetFilters();toast(`${meta.plants.length}種を保存しました。圏外でも使えます`);await tryShare();if(!INSIDE)location.hash='';route();
}
async function importRec(r){
 rec=await allRec();
 for(const id in r){const a=rec[id]||{fav:false,logs:[]},b=r[id];const seen=new Set(a.logs.map(x=>x.t));
  rec[id]={fav:a.fav||!!b.fav,logs:a.logs.concat((b.logs||[]).filter(x=>!seen.has(x.t))).sort((x,y)=>y.t-x.t)}}
 await tx(['rec'],t=>{for(const id in rec)t.objectStore('rec').put(rec[id],id)});await tryShare();toast('記録を戻しました');route();
}
async function saveRec(id,v){const old=rec[id];rec[id]=v;try{if(SY.on){await SY.save(id,old,v);return true}await tx(['rec'],t=>t.objectStore('rec').put(v,id));await mirror(id,v.logs||[]);return true}catch(e){toast('記録を保存できませんでした。iPhoneの空き容量を確かめてください');return false}}
/* 控え：最後に取った日と、そのときの記録の数を覚えておく */
const nLogs=()=>Object.values(rec).reduce((a,r)=>a+(r.logs?.length||0),0);
const bk=()=>{try{return JSON.parse(localStorage.getItem(ME+'-backup'))||{n:0}}catch(e){return{n:0}}};
const nOwn=()=>Object.values(rec).reduce((a,r)=>a+(r.logs||[]).filter(l=>!l.o).length,0);
const newLogs=()=>SY.on?0:Math.max(0,nOwn()-bk().n);
async function exportRec(){
 const n=nOwn(),done=()=>{const t=new Date();try{localStorage.setItem(ME+'-backup',JSON.stringify({n,d:`${t.getFullYear()}年${t.getMonth()+1}月${t.getDate()}日`}))}catch(e){}toast('控えを書き出しました');route()};
 const d=new Date(),name=`${MY.name}の記録_${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}.json`;
 const file=new File([JSON.stringify({kind:ME+'-record',rec})],name,{type:'application/json'});
 if(navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file]})}catch(e){if(e.name!=='AbortError')toast('書き出せませんでした。もう一度お試しください');return}done()}
 else{const u=URL.createObjectURL(file);el('a',{href:u,download:name}).click();setTimeout(()=>URL.revokeObjectURL(u),5000);done()}
}

/* 一覧 */
function resetFilters(){const m=new Date().getMonth()+1;st={q:'',m:0,c:'',p:'',r:'',y:''};st.auto=set.plants.some(p=>p.months.includes(m));if(st.auto)st.m=m;$('#q').value=''}
const hit=p=>{const r=rec[p.id];return(!st.m||p.months.includes(st.m))&&(!st.y||p.type.includes(st.y))&&(!st.c||p.color.includes(st.c))&&(!st.p||p.place.includes(st.p))&&(!st.r||(st.r==='fav'?r?.fav:st.r==='no'?!r?.logs?.length:r?.logs?.length))};
const byId=id=>set.plants.find(x=>x.id===id);
function find(){
 const q=norm(st.q);if(!q)return set.plants.filter(hit).map(p=>[p,'']);
 const out=[];for(const p of set.plants){if(!hit(p))continue;const n=norm(p.name);
  let s=n===q?0:n.startsWith(q)?1:n.includes(q)?2:9,why='';
  if(s===9){const a=[...p.alias,...p.kanji.split('、')].find(x=>norm(x).includes(q));if(a){s=3;why='別名・漢字：'+a}}
  if(s===9){const a=(p.sim||[]).find(x=>norm(x).includes(q));if(a){s=4;why='似ている木：'+a}}
  if(s===9&&norm(p.fam).includes(q)){s=5;why=p.fam}
  if(s<9)out.push([p,why,s])}
 return out.sort((a,b)=>a[2]-b[2]);
}
function chips(box,items,key){box.replaceChildren(...items.map(([v,label,color])=>{const b=el('button',{className:'chip',type:'button'});b.setAttribute('aria-pressed',String(st[key]===v));if(v==='fav')b.setAttribute('aria-label','お気に入り');
 if(color){const d=el('span',{className:'dot'});d.style.background=color;b.append(d)}b.append(label);
 b.onclick=()=>{st[key]=st[key]===v?(key==='m'?0:''):v;const x=box.scrollLeft;draw();box.scrollLeft=x};return b}))}
let drawNo=0;
async function draw(){
 const no=++drawNo,now=new Date().getMonth()+1;
 chips($('#fm'),[[0,'すべて'],...Array.from({length:12},(_,i)=>[i+1,(i+1)+'月'+(i+1===now?'（今月）':'')])],'m');
 chips($('#fc'),COLORS.map(([n,c])=>[n,n,c]),'c');chips($('#fp'),PLACES.map(n=>[n,n]),'p');chips($('#fr'),[['log','過去に見た'],['fav','♥\uFE0E'],['no','まだ見ていない']],'r');
 if(TREE)chips($('#fy'),TYPES.map(n=>[n,n]),'y');
 if(!draw.done){draw.done=true;const b=$('#fm').querySelector('[aria-pressed=true]');$('#fm').scrollLeft=b.offsetLeft-$('#fm').offsetLeft-60}
 const res=find(),some=st.m||st.c||st.p||st.r||st.y;$('#cnt').textContent=res.length+'種';$('#clear').hidden=!(st.q||some);
 const note=$('#note');let t='';
 if(!res.length)t=st.q&&some?'この条件では見つかりません。「条件をすべて消す」を押して、名前だけで探してみてください。':st.r==='no'?`まだ見ていない${W}はありません。`:st.r?`まだ記録がありません。${W}のページで付けられます。`:some?'この条件では見つかりません。条件を1つ減らしてみてください。':`見つかりません。名前の一部だけでも探せます（例：${TREE?'さくら':'すみれ'}）。`;
 else if(!st.auto&&!st.q&&!some)t=`${now}月に咲く花が見つからないため、全種を表示しています。`;
 note.textContent=t;note.hidden=!t;
 const u=newLogs();$('#bk').hidden=u<5;$('#bk').textContent=`控えを取っていない記録が${u}件あります。ここを押すと控えの画面を開きます。`;
 if(no!==drawNo)return;
 lazyOff();
 const cards=res.map(([p,why])=>{const i=el('img',{alt:''});i.width=i.height=320;i.dataset.k=p.thumb;
  const b=el('button',{className:'card',type:'button'},i,el('div',{},el('b',{},p.name),el('small',{},why||when(p))));if(rec[p.id]?.logs?.length)b.append(el('i',{},'✓ 過去に見た'));b.onclick=()=>{scrollY0=scrollY;go(p.id)};return b});
 $('#cards').replaceChildren(...cards);cards.forEach(c=>lazy.observe(c.firstChild));
}
/* 一覧の画像は、見えている所の近くだけ読み込み、離れたら手放す */
const drop=i=>{if(i.src){URL.revokeObjectURL(i.src);i.removeAttribute('src')}};
const lazy=new IntersectionObserver(es=>es.forEach(async e=>{const i=e.target;i.on=e.isIntersecting;if(!i.on)return drop(i);if(i.src)return;const b=await get('img',i.dataset.k);if(b&&i.on&&!i.src&&i.isConnected)i.src=URL.createObjectURL(new Blob([b],{type:'image/jpeg'}))}),{rootMargin:'900px 0px'});
const lazyOff=()=>{lazy.disconnect();document.querySelectorAll('#cards img').forEach(i=>{i.on=false;drop(i)})};
/* 画面の移動。d=アプリの中で何画面進んだか */
const go=id=>{history.pushState({d:(history.state?.d||0)+1},'','#'+id);route()};
const goBack=()=>{if(history.state?.d)history.back();else if(INSIDE)parent.closeOther();else location.hash=''};

/* 部品 */
const zoom=async(k,a,cls,cap)=>{const i=await img(k,a),b=el('button',{className:cls||'',type:'button'},i,cap?el('span',{},cap):null);b.setAttribute('aria-label',a+'を拡大');b.onclick=()=>view(i);return b};
const backBtn=()=>{const b=el('button',{className:'btn',type:'button'},'もどる');b.onclick=goBack;return b};
const pagesSec=async(ks,t)=>{const pg=el('div',{className:'pages'});for(const k of ks)pg.append(await zoom('pg'+k,`本の${k}ページ`,'fig'));return el('section',{className:'sec'},el('h2',{},t),pg)};
/* 読みもの（本の図鑑以外のページ） */
async function reading(n){
 const r=n===''?null:set.read[+n],s=el('section',{className:'sec'},el('h2',{},r?r.t:'読みもの'));
 if(r){s.append(el('p',{className:'hint'},'押すと大きくなります。'));for(const[i,k]of r.k.entries())s.append(await zoom(k,`${r.t}（${i+1}枚目）`,'fig'))}
 else set.read.forEach((x,i)=>{const b=el('button',{className:'btn wide',type:'button'},`${x.t}（${x.k.length}ページ）`);b.onclick=()=>go('read'+i);s.append(b)});
 clearOld();$('#detail').replaceChildren(el('div',{className:'bar'},backBtn()),s);
}
/* 詳細 */
async function detail(p){
 const r=rec[p.id]||{fav:false,logs:[]},box=$('#detail');
 const back=backBtn();
 const seen=el('button',{className:'btn seen',type:'button'}),logs=logSec(p,seen);
 const fav=el('button',{className:'btn heart',type:'button'});fav.innerHTML='<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M12 20.5C5 15.4 2.5 12 2.5 8.4 2.5 5.6 4.7 3.5 7.3 3.5c1.9 0 3.7 1.1 4.7 2.9 1-1.800 2.8-2.9 4.7-2.9 2.600 0 4.800 2.100 4.800 4.900 0 3.600-2.500 7-9.500 12.100z"/></svg>';fav.setAttribute('aria-label','お気に入り');
 const setFav=on=>fav.setAttribute('aria-pressed',String(!!on));setFav(r.fav);
 fav.onclick=async()=>{const v={logs:[],...(rec[p.id]||{})};v.fav=!v.fav;if(await saveRec(p.id,v)){setFav(v.fav);toast(v.fav?'お気に入りに入れました':'お気に入りから外しました')}};
 const shots=el('div',{className:'shots'},...await Promise.all(p.photos.map((f,i)=>zoom(f.k,`${p.name}の写真${p.photos.length>1?i+1:''}`,'',f.c))));
 const months=m=>el('div',{className:'months'},...Array.from({length:12},(_,i)=>el('span',{className:m.includes(i+1)?'on':''},String(i+1))));
 const rows=TREE?[['花',p.mtxt,p.months],['実',p.fr,p.frm],['花の色',p.color.join('、')],['見られる所',p.plant],['種類',p.typet],['別名',p.alias.join('、')],['似ている木',p.simt],['原産地',p.org],['自生地',p.nat],['植栽の範囲',p.area],['用途',p.use],['科',p.fam],['学名',p.sci],['英名',p.eng]]
  :[['花の時期',p.mtxt,p.months],['環境',p.env.join('、')],['分布',p.area],['花の色',p.color.join('、')],['別名',p.alias.join('、')],['科・属',p.fam]];
 const dl=el('dl');for(const[k,v,m]of rows)if(v&&v!=='なし')dl.append(el('dt',{},k),el('dd',{},v,m?.length?months(m):null));
 const sec=(t,...c)=>el('section',{className:'sec'},el('h2',{},t),...c);
 const parts=[el('div',{className:'bar'},back,seen,fav),el('div',{className:'name'},el('h1',{},p.name),el('p',{},p.kanji)),twinBtn(p),shots].filter(Boolean);
 if(p.photos.length>1)parts.push(el('p',{className:'note',style:'margin-top:10px'},`写真は${p.photos.length}枚あります。横に動かすと次が見えます。`));
 if(TREE){
  const star=el('dl',{className:'rate'});['見つけやすさ','花の美しさ','したたかさ'].forEach((t,i)=>star.append(el('dt',{},t),el('dd',{'aria-label':`3つのうち${p.rate[i]}`},'●'.repeat(p.rate[i])+'○'.repeat(3-p.rate[i]))));
  parts.push(el('div',{className:'key'},el('p',{},p.phrase),star));
  const f=sec('木の話');for(const[i,k]of p.text.entries())f.append(await zoom(k,`${p.name}の話（${i+1}／${p.text.length}）`,'fig'));parts.push(f);
  parts.push(sec('木をおぼえる短歌',el('p',{className:'lead'},p.tanka.join('\n'))));
  const near=p.sim.map(n=>set.plants.find(x=>x!==p&&[x.name,...x.alias].some(y=>norm(y)===norm(n)))).filter((x,i,l)=>x&&l.indexOf(x)===i);
  if(near.length){const c=el('div',{className:'cmp'});for(const x of near){const b=el('button',{type:'button'},await img(x.thumb,x.name),el('div',{},el('b',{},x.name),el('small',{},when(x))));b.onclick=()=>go(x.id);c.append(b)}parts.push(sec('似ている木',c))}
 }else parts.push(sec('解説',el('p',{className:'lead'},p.desc)));
 parts.push(sec('基本の情報',dl),logs,await pagesSec(p.pages,'本のページ'));
 clearOld();box.replaceChildren(...parts);
}
let oldUrls=[];const clearOld=()=>{oldUrls.forEach(URL.revokeObjectURL);oldUrls=[]};
/* 「過去に見た」：押すと今日の日付で残る。今日押した分（場所・メモなし）は、もう一度押すと取り消せる */
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
function logSec(p,seen){
 const sec=el('section',{className:'sec'}),logsOf=()=>rec[p.id]?.logs||[];
 const keep=async logs=>{const ok=await saveRec(p.id,{fav:false,...(rec[p.id]||{}),logs});if(ok)paint();return ok};
 seen.onclick=async()=>{seen.disabled=true;const logs=logsOf(),x=logs.find(l=>l.q&&l.d===today()&&!l.p&&!l.m);
  if(await keep(x?logs.filter(l=>l!==x):[{t:Date.now(),d:today(),p:'',m:'',q:1},...logs]))toast(x?'今日の記録を取り消しました':'今日の日付で記録しました');seen.disabled=false};
 const lab=(t,i)=>el('label',{},t,i);
 const row=l=>{const isL=y=>y===l||(y.t===l.t&&!logsOf().includes(l)); // そろえたあとは別の写しになるので、時刻で見分ける
  const del=el('button',{className:'link',type:'button'},'消す'),ed=el('button',{className:'link',type:'button'},'書き足す');
  del.onclick=()=>{if(confirm('この記録を消しますか？'))keep(logsOf().filter(y=>!isL(y)))};
  const box=el('div',{className:'log'},el('p',{},[l.d?l.d.replace(/-/g,'/'):'日付なし',l.p,l.m].filter(Boolean).join('\n')),el('div',{className:'acts'},ed,del));
  ed.onclick=()=>{const date=el('input',{type:'date',className:'in',value:l.d||''}),place=el('input',{className:'in',placeholder:'例：幕山の登り口',value:l.p||''}),memo=el('textarea',{className:'in',rows:2,value:l.m||''}),ok=el('button',{className:'btn main wide',type:'button'},'保存');
   ok.onclick=async()=>{if(await keep(logsOf().map(y=>isL(y)?{...l,d:date.value,p:place.value.trim(),m:memo.value.trim()}:y)))toast('保存しました')};
   box.className='log edit';box.replaceChildren(lab('日付',date),lab('場所',place),lab('メモ',memo),ok)};
  return box};
 const paint=()=>{const logs=logsOf(),on=logs.length>0;seen.textContent=on?'✓ 過去に見た':'過去に見た';seen.setAttribute('aria-pressed',String(on));
  sec.replaceChildren(el('h2',{},'見た記録'),...(on?logs.map(row):[el('p',{className:'hint'},'上の「過去に見た」を押すと、今日の日付がここに残ります。')]),...(sharedNote(p)?[el('p',{className:'hint'},sharedNote(p))]:[]))};
 paint();return sec;
}

/* 拡大表示 */
const V=$('#viewer'),vi=V.querySelector('img');let z={s:1,x:0,y:0,min:1},pts=new Map(),tap=0,moved=false;
const put=()=>{const w=vi.naturalWidth*z.s,h=vi.naturalHeight*z.s,W=innerWidth,H=innerHeight;z.x=w<=W?(W-w)/2:Math.min(0,Math.max(W-w,z.x));z.y=h<=H?(H-h)/2:Math.min(0,Math.max(H-h,z.y));vi.style.transform=`translate(${z.x}px,${z.y}px) scale(${z.s})`};
const scaleAt=(s,cx,cy)=>{s=Math.min(z.min*8,Math.max(z.min,s));z.x=cx-(cx-z.x)*s/z.s;z.y=cy-(cy-z.y)*s/z.s;z.s=s;put()};
function view(i){vi.onload=()=>{z.min=z.s=Math.min(innerWidth/vi.naturalWidth,innerHeight/vi.naturalHeight);z.x=z.y=0;put()};vi.style.width='auto';vi.src=i.src;vi.alt=i.alt;V.hidden=false;document.body.style.overflow='hidden';history.pushState({v:1,d:history.state?.d||0},'')}
const hideV=()=>{V.hidden=true;document.body.style.overflow='';pts.clear()};
$('#vclose').onclick=()=>history.back();
V.addEventListener('pointerdown',e=>{if(e.target.id==='vclose')return;V.setPointerCapture(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);if(pts.size===1)moved=false;else moved=true});
V.addEventListener('pointermove',e=>{const a=pts.get(e.pointerId);if(!a)return;const b=[e.clientX,e.clientY];
 if(pts.size===1){if(Math.hypot(b[0]-a[0],b[1]-a[1])<4&&!moved)return;moved=true;z.x+=b[0]-a[0];z.y+=b[1]-a[1];pts.set(e.pointerId,b);put()}
 else{const o=[...pts].find(([k])=>k!==e.pointerId)[1],d0=Math.hypot(a[0]-o[0],a[1]-o[1])||1,d1=Math.hypot(b[0]-o[0],b[1]-o[1]);pts.set(e.pointerId,b);z.x+=(b[0]-a[0])/2;z.y+=(b[1]-a[1])/2;scaleAt(z.s*d1/d0,(b[0]+o[0])/2,(b[1]+o[1])/2)}});
const up=e=>{if(!pts.delete(e.pointerId))return;if(!moved&&!pts.size&&e.type==='pointerup'){const n=Date.now();if(n-tap<350){scaleAt(z.s>z.min*1.2?z.min:z.min*3,e.clientX,e.clientY);tap=0}else tap=n}};
V.addEventListener('pointerup',up);V.addEventListener('pointercancel',up);addEventListener('resize',()=>{if(!V.hidden)vi.onload()});

/* 設定・初回 */
async function setup(first){
 const b=$('#setup'),pick=el('button',{className:'btn main wide',type:'button'},first?'データファイルを読み込む':'ファイルを読み込む（データ・記録）');pick.onclick=()=>$('#file').click();
 const w=el('div',{className:'setup'});
 if(!first){const x=el('button',{className:'btn',type:'button'},'もどる');x.onclick=goBack;w.append(el('div',{className:'bar'},x))}
 const hadRec=Object.keys(rec).length>0;
 if(first)w.append(el('section',{className:'sec'},el('h2',{},document.title+' はじめの準備'),el('p',{},hadRec?'図鑑のデータがiPhoneから消えています。見た記録は残っています。もう一度データファイルを読み込んでください。':'写真の入ったデータファイルを、最初に1回だけ読み込みます。終わると圏外でも使えます。'),el('ol',{},el('li',{},'下のボタンを押す'),el('li',{},'「ファイルを選択」を選ぶ'),el('li',{},'「'+MY.zip+'」を選ぶ')),pick));
 else{const n=nLogs(),k=bk(),ex=el('button',{className:'btn wide',type:'button'},'記録を書き出す（控えを取る）');ex.onclick=exportRec;
  w.append(el('section',{className:'sec'},el('h2',{},'入っているデータ'),el('p',{},`『${set.title}』　${set.plants.length}種`),'',el('p',{id:'off'},'')),
   SY.section(),el('section',{className:'sec'},el('h2',{},'見た記録の控え'),el('p',{},`記録は${n}件です。${SY.where()}`),el('p',{id:'bkinfo'},(k.d?`最後に控えを取った日：${k.d}`:'まだ控えを取っていません。')+(newLogs()?`（控えていない記録が${newLogs()}件あります）`:'')),ex,el('p',{},'押したあと「“ファイル”に保存」を選び、「iCloud Drive」に入れてください。iPhoneが壊れても残ります。元に戻すときは、下のボタンからそのファイルを選びます。'),pick),
   el('section',{className:'sec'},el('h2',{},'使うときの注意'),el('p',{},'食べられるかどうかの判断には使わないでください。毒の有無を網羅した図鑑ではありません。'),el('p',{},'科の名前や学名は本のとおりです。ほかの図鑑と違うことがあります。花の色と場所は、探しやすいように付けた目安です。'),el('p',{},`写真・解説は${TREE?'『ワイド判 散歩が楽しくなる 樹の手帳』（岩谷美苗 著、東京書籍）':'『山野草ガイドブック』（高橋秀男 監修、平野隆久 写真、永岡書店）'}からのものです。ご自身の学習用にとどめ、データを人に渡したり公開したりしないでください。`)))}
 b.replaceChildren(w);
 if(!first){const c='serviceWorker'in navigator&&navigator.serviceWorker.controller;$('#off').textContent=c?'圏外で使う準備はできています。':'圏外で使う準備がまだです。電波のある所でアプリを一度閉じて、開き直してください。'}
}
$('#file').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{toast('読み込んでいます…');await importFile(f)}catch(x){toast(x.name==='QuotaExceededError'?'iPhoneの空き容量が足りません':x.message||'読み込めませんでした')}};

/* ホーム画面のアプリとしてではなく、ブラウザで開いたときの注意 */
const asApp=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
let usual=false;try{usual=localStorage.getItem(ME+'-usual')==='1'}catch(e){}
$('#where').hidden=asApp||usual||INSIDE;
$('#whereOk').onclick=()=>{try{localStorage.setItem(ME+'-usual','1')}catch(e){}$('#where').hidden=true};

let routeNo=0;
async function route(){
 if(!V.hidden)hideV();const no=++routeNo,h=decodeURIComponent(location.hash.slice(1));const show=id=>['list','detail','setup'].forEach(x=>$('#'+x).hidden=x!==id);
 if(!set){await setup(true);show('setup');return}
 if(h==='setting'){await setup(false);show('setup');scrollTo(0,0);return}
 const p=byId(h),rd=/^read(\d*)$/.exec(h);
 if(p||rd){oldUrls=oldUrls.concat(urls);urls=[];lazyOff();$('#cards').replaceChildren();await(p?detail(p):reading(rd[1]));if(no!==routeNo)return;show('detail');scrollTo(0,0);return}
 show('list');linkRow();await draw();if(no!==routeNo)return;scrollTo(0,scrollY0);
}
addEventListener('popstate',()=>{if(!V.hidden)hideV()});
addEventListener('hashchange',route);
$('#menuBtn').onclick=$('#bk').onclick=()=>{scrollY0=scrollY;go('setting')};
$('#glossBtn').onclick=()=>{scrollY0=scrollY;go('read')};
$('#clear').onclick=()=>{st={q:'',m:0,c:'',p:'',r:'',y:'',auto:true};$('#q').value='';draw()};
let qt;$('#q').oninput=e=>{clearTimeout(qt);qt=setTimeout(()=>{st.q=e.target.value;if(st.q&&st.auto&&st.m){st.m=0}draw()},150)};
$('#q').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.target.blur()};
(async()=>{
 try{db=await open_();set=await get('meta','set')||null;rec=await allRec();await SY.init();if(set){const k=Object.keys(set.images);if(!await get('img',k[0])||!await get('img',k[k.length-1]))set=null}}catch(e){toast('保存場所を開けませんでした。Safariの「プライベート」を切ってください')}
 if(set){resetFilters();await tryShare()}await route();SY.kick();
 if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
