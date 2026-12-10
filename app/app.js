/* HNewTab Web — a read-only view of the HNewTab extension's shortcuts on any browser, computer or phone.
   Data: the extension's Google Drive sync file (appDataFolder/hnewtab.json = {groups, settings}), read with the same
   OAuth client. Sign-in is the implicit flow by redirect (works on phones, no pop-ups); the 1-hour token is kept in
   localStorage, and the last downloaded data in IndexedDB so the page shows instantly and offline.
   Background: Bing photo of the day (through bing.biturl.top, which allows CORS) or a solid colour. */
'use strict';
const VER='1.0.5';
const CLIENT_ID='975088999698-qgfq11h7vq2asjo0808093d2pmbrvjn7.apps.googleusercontent.com';
const SCOPE='https://www.googleapis.com/auth/drive.appdata email';
const API='https://www.googleapis.com/drive/v3/files',FILE='hnewtab.json';
const $=id=>document.getElementById(id);
const DEMO=/^(localhost|127\.0\.0\.1)$/.test(location.hostname)&&new URLSearchParams(location.search).has('demo');
const pad=n=>String(n).padStart(2,'0');

/* ---------- language: the extension's setting (mirrored here), else the browser's ---------- */
const LANG=(()=>{const v=localStorage.getItem('hntw:lang');return v==='ko'||v==='en'?v:/^ko\b/i.test(navigator.language||'')?'ko':'en'})();
const LOC=LANG==='ko'?'ko-KR':'en-US';
const EN={'찾기':'Find','새로 고침':'Refresh','설정':'Settings','그룹':'Groups',
'크롬 확장 HNewTab 의 바로가기를 Google Drive 에서 불러와 봅니다.':'See the shortcuts of the HNewTab Chrome extension, loaded from your Google Drive.',
'Google 로 로그인':'Sign in with Google','닫기':'Close','바로가기 이름 (초성도 됩니다)':'Shortcut name',
'배경':'Background','오늘의 사진':'Photo of the day','단색':'Solid color','← 이전 사진':'← Previous','다음 사진 →':'Next →','색':'Color','어둡게':'Dim',
'바로가기':'Shortcuts','시계':'Clock','새 탭에서 열기':'Open in a new tab','시계 보이기':'Show clock','계정':'Account','지금 새로 고침':'Refresh now','로그아웃':'Sign out',
'보기 전용입니다. 바로가기·아이콘·그룹은 크롬 확장 HNewTab 에서 고치면 Drive 동기화로 여기에 나타납니다. 이 기기에는 마지막으로 받은 내용이 저장돼 로그인 없이도 바로 보입니다.':
'View only. Edit shortcuts, icons and groups in the HNewTab Chrome extension; Drive sync brings them here. This device keeps the last copy, so the page shows at once, even signed out.',
'오전':'AM','오후':'PM','받는 중…':'Loading…','최신입니다':'Up to date','새 내용을 받았습니다':'Updated','로그인이 필요합니다':'Sign-in needed',
'Drive 에 아직 동기화된 내용이 없습니다. 크롬 확장 설정 → 동기화·백업에서 Google Drive 를 연결하세요.':'Nothing synced to Drive yet. Connect Google Drive in the extension (Settings → Sync & backup).',
'불러오지 못했습니다: ':'Could not load: ','로그인하지 못했습니다: ':'Sign-in failed: ','허용하지 않았습니다':'Access was not allowed',
'크롬 페이지는 확장에서만 열립니다.':'Chrome pages only open from the extension.','주소가 없는 바로가기입니다.':'This shortcut has no address.',
'결과 없음':'No results','마지막으로 받은 때: ':'Last update: ','로그인: ':'Signed in: ','로그인 안 됨 (저장된 내용 보는 중)':'Signed out (showing the saved copy)',
'로그아웃했습니다. 이 기기에 저장된 내용도 지웠습니다.':'Signed out. The copy saved on this device was removed too.','오늘의 사진을 받지 못해 단색으로 보입니다.':'Could not get the photo of the day; showing a solid color.',
'로그인 정보가 맞지 않습니다':'The sign-in response did not match','폴더':'Folder','미리보기 데이터':'Demo data'};
const $t=s=>LANG==='en'&&EN[s]!=null?EN[s]:s;
function i18nDom(){
  document.documentElement.lang=LANG;if(LANG==='ko')return;
  const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;
  while((n=w.nextNode())){const k=n.nodeValue.replace(/\s+/g,' ').trim();if(k&&EN[k]!=null)n.nodeValue=n.nodeValue.replace(n.nodeValue.trim(),EN[k])}
  for(const el of document.querySelectorAll('[title],[placeholder],[aria-label]'))for(const a of ['title','placeholder','aria-label']){const v=el.getAttribute(a);if(v&&EN[v]!=null)el.setAttribute(a,EN[v])}
}

/* ---------- small storage ---------- */
const idb=(()=>{let p;const open=()=>p||(p=new Promise((res,rej)=>{const r=indexedDB.open('hntw',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}));
  const tx=async(mode,f)=>{const d=await open();return new Promise((res,rej)=>{const t=d.transaction('kv',mode),q=f(t.objectStore('kv'));t.oncomplete=()=>res(q&&q.result);t.onerror=()=>rej(t.error)})};
  return {get:k=>tx('readonly',s=>s.get(k)),set:(k,v)=>tx('readwrite',s=>s.put(v,k)),del:k=>tx('readwrite',s=>s.delete(k))}})();
const PREF_DEF={bg:'bing',color:'',dim:15,bingIdx:0,newTab:null,clock:null};
let P={...PREF_DEF,...(()=>{try{return JSON.parse(localStorage.getItem('hntw:prefs')||'{}')}catch{return {}}})()};
const savePrefs=()=>localStorage.setItem('hntw:prefs',JSON.stringify(P));

/* ---------- Google sign-in (implicit flow, by redirect) ---------- */
const TK='hntw:tok';
class AuthErr extends Error{}
function tok(){try{const v=JSON.parse(localStorage.getItem(TK)||'null');return v&&v.t&&v.exp>Date.now()?v:null}catch{return null}}
const redirectUri=()=>location.origin+location.pathname.replace(/index\.html$/,'');
function signIn(silent){
  const state=crypto.getRandomValues(new Uint32Array(4)).join('-');sessionStorage.setItem('hntw:state',state);
  const q={client_id:CLIENT_ID,redirect_uri:redirectUri(),response_type:'token',scope:SCOPE,include_granted_scopes:'true',state};
  if(silent)q.prompt='none';const em=localStorage.getItem('hntw:email');if(em)q.login_hint=em;
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams(q));
}
// Google sends the user back with #access_token=… (or #error=…); take it and clean the address bar
function takeReturn(){
  const h=location.hash;if(!/[#&](access_token|error)=/.test(h))return null;
  const p=new URLSearchParams(h.slice(1));history.replaceState(null,'',location.pathname+location.search);
  const st=sessionStorage.getItem('hntw:state');sessionStorage.removeItem('hntw:state');
  if(p.get('error'))return {error:p.get('error')};
  if(!st||p.get('state')!==st)return {error:'state'};
  localStorage.setItem(TK,JSON.stringify({t:p.get('access_token'),exp:Date.now()+(Math.max(300,+p.get('expires_in')||3600)-120)*1000}));
  return {ok:true};
}
async function drive(url){
  const t=tok();if(!t)throw new AuthErr();
  const r=await fetch(url,{headers:{Authorization:'Bearer '+t.t},cache:'no-store'});
  if(r.status===401){localStorage.removeItem(TK);throw new AuthErr()}
  if(!r.ok)throw new Error('HTTP '+r.status);
  return r;
}
async function whoami(){try{const r=await drive('https://openidconnect.googleapis.com/v1/userinfo');const e=(await r.json()).email;if(e)localStorage.setItem('hntw:email',e)}catch(e){}}
/* -> 'same' | 'new' | 'none'; only downloads the file when its rev changed */
async function pull(){
  const q=new URLSearchParams({spaces:'appDataFolder',q:"name='"+FILE+"' and trashed=false",fields:'files(id,appProperties,modifiedTime)',orderBy:'modifiedTime desc'});
  const f=((await (await drive(API+'?'+q)).json()).files||[])[0];
  if(!f)return 'none';
  const rev=+((f.appProperties||{}).rev)||0,c=await idb.get('data');
  if(c&&c.id===f.id&&c.rev===rev){c.at=Date.now();await idb.set('data',c);return 'same'}
  const d=await (await drive(API+'/'+f.id+'?alt=media')).json();
  await idb.set('data',{id:f.id,rev,at:Date.now(),data:{groups:d.groups||[],settings:d.settings||{}}});
  return 'new';
}

/* ---------- data and look ---------- */
let G=[],CF=null,CUR=localStorage.getItem('hntw:cur')||'';
const DEF={cols:9,isz:80,gap:8,newtab:false,ic:{sh:6,ol:0,oc:'#ffffff',sc:'#000000',shOn:true},
  lb:{show:true,color:'#ffffff',size:14,lines:2,sh:4,ol:0,oc:'#000000',sc:'#000000',bold:false,shOn:true},
  clock:{show:true,h12:false,sec:false,date:true},bg:{color:'#2b4a6b'},font:{},lang:''};
CF=JSON.parse(JSON.stringify(DEF));
const merge=(a,b)=>{const o={...a};for(const k in b||{})o[k]=a[k]&&typeof a[k]==='object'&&!Array.isArray(a[k])&&b[k]&&typeof b[k]==='object'?merge(a[k],b[k]):b[k];return o};
function useData(d){
  G=(d.groups||[]).filter(g=>g&&Array.isArray(g.items));CF=merge(DEF,d.settings||{});
  const want=CF.lang==='ko'||CF.lang==='en'?CF.lang:'';
  if((localStorage.getItem('hntw:lang')||'')!==want){want?localStorage.setItem('hntw:lang',want):localStorage.removeItem('hntw:lang');
    if((want||(/^ko\b/i.test(navigator.language||'')?'ko':'en'))!==LANG){location.reload();return false}}
  if(!G.some(g=>g.id===CUR))CUR=(G[0]||{}).id||'';
  return true;
}
const ring=(px,c)=>{if(!px)return [];const o=[];for(let a=0;a<8;a++){const r=a*Math.PI/4;o.push(`${(Math.cos(r)*px).toFixed(2)}px ${(Math.sin(r)*px).toFixed(2)}px 0 ${c}`)}return o};
const fq=n=>String(n||'').replace(/["\\]/g,'').trim();
function applyLook(){
  const r=document.documentElement.style,vw=innerWidth,narrow=vw<600;
  // a phone gets at least 4 columns: the icon shrinks to fit, never grows past the extension's size
  const isz=narrow?Math.max(44,Math.min(CF.isz,Math.floor((vw-20)/4)-34)):Math.min(CF.isz,96);
  r.setProperty('--isz',isz+'px');r.setProperty('--cols',CF.cols);r.setProperty('--rgap',(narrow?Math.min(CF.gap,6):CF.gap)+'px');
  const lb=CF.lb,ic=CF.ic;
  r.setProperty('--lbC',lb.color||'#fff');r.setProperty('--lbS',(narrow?Math.min(lb.size,12.5):lb.size)+'px');r.setProperty('--lbL',lb.lines||2);r.setProperty('--lbW',lb.bold?700:400);
  const t=ring(lb.ol,lb.oc);if(lb.sh&&lb.shOn!==false)t.push(`0 1px ${lb.sh}px ${(lb.sc||'#000000')}cc`);r.setProperty('--lbFx',t.length?t.join(','):'none');
  const f=[];if(ic.ol)for(const [x,y] of [[1,0],[-1,0],[0,1],[0,-1]])f.push(`drop-shadow(${x*ic.ol}px ${y*ic.ol}px 0 ${ic.oc})`);
  if(ic.sh&&ic.shOn!==false)f.push(`drop-shadow(0 ${(ic.sh/3).toFixed(1)}px ${(ic.sh/2).toFixed(1)}px ${(ic.sc||'#000000')}73)`);r.setProperty('--icFx',f.length?f.join(' '):'none');
  document.body.classList.toggle('nolabels',lb.show===false);
  // fonts chosen in the extension, if this device has them (same @font-face alias trick, so a single weight works too)
  let css='';for(const [k,v] of [['ui','--fUi'],['ck','--fCk'],['dt','--fDt'],['lb','--fLb']]){const n=fq((CF.font||{})[k]);
    if(n){css+='@font-face{font-family:"hntF-'+k+'";src:local("'+n+'")}\n';r.setProperty(v,'"hntF-'+k+'","'+n+'"')}else r.removeProperty(v)}
  let s=$('hntFonts');if(!s){s=document.createElement('style');s.id='hntFonts';document.head.append(s)}s.textContent=css;
  $('top').hidden=!(P.clock??CF.clock.show);
}

/* ---------- tiles ---------- */
const COLORS=['#e5484d','#f76b15','#e2a300','#30a46c','#12a594','#0090ff','#3e63dd','#8e4ec6','#d6409f','#6f6e77'];
const colorFor=s=>{let h=0;for(const ch of s||'?')h=(h*31+ch.codePointAt(0))>>>0;return COLORS[h%COLORS.length]};
const letters=t=>{const a=Array.from((t||'?').trim());return /[a-z0-9]/i.test(a[0]||'')?a.slice(0,2).join(''):(a[0]||'?')};
const letterOf=s=>s.letter||{text:letters(s.title),bg:colorFor(s.title),fg:'#ffffff'};
const mctx=document.createElement('canvas').getContext('2d');
// same as the extension: L = {text, sz (size %), b (bold)}; a typed line break is kept, otherwise up to 5 lines by itself
function fitLetter(el,L,box){
  const text=String(L.text||'?'),wt=L.b?800:600,sz=+L.sz,sc=(sz>=30&&sz<=150?sz:100)/100;
  mctx.font=wt+' 100px '+(getComputedStyle(document.body).fontFamily||'sans-serif');
  const W=s=>Math.max(1,mctx.measureText(s).width)/100,inner=box*0.84;let best;
  if(/\n/.test(text)){const ls=text.split('\n'),k=ls.length;best={k,fs:Math.min(box*0.46,inner/(k*1.1),inner/(Math.max(...ls.map(W))*1.05)),pre:true}}
  else{const w=W(text),word=Math.max(...text.split(/\s+/).map(W)),n=[...text].length;best={k:1,fs:Math.min(box*0.46,inner/w)};
    for(let k=2;k<=Math.min(5,n);k++){const fs=Math.min(inner/(k*1.1),inner/(Math.max(word,w/k)*1.15));if(fs>best.fs*1.08)best={k,fs}}}
  el.style.fontSize=Math.max(6,best.fs*sc).toFixed(1)+'px';el.style.fontWeight=wt;
  el.classList.toggle('pre',!!best.pre);el.classList.toggle('wrap',!best.pre&&best.k>1);el.style.webkitLineClamp=!best.pre&&best.k>1?best.k:'';
}
const okImg=u=>typeof u==='string'&&/^(data:image\/|https:)/.test(u);
const okUrl=u=>typeof u==='string'&&/^(https?|mailto|ftp):/i.test(u);
const isz=()=>parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--isz'))||64;
function icon(s,box,cls){
  const sp=document.createElement('span');if(cls)sp.className=cls;
  if(okImg(s.icon)){const im=new Image();im.src=s.icon;im.alt='';im.decoding='async';if(s.round&&cls)im.style.borderRadius=s.round+'%';sp.append(im)}
  else{const L=letterOf(s);if(cls)sp.classList.add('letter');sp.style.background=L.bg||'transparent';if(s.round!=null)sp.style.borderRadius=s.round+'%';
    const t=document.createElement('span');t.className='lt';t.textContent=L.text||'?';t.style.color=L.fg||'#fff';fitLetter(t,L,box);sp.append(t)}
  return sp;
}
function tile(s){
  const lb=document.createElement('span');lb.className='lb';lb.textContent=s.title||'';
  if(s.type==='folder'){
    const b=document.createElement('button');b.type='button';b.className='tile';b.title=s.title+' ('+s.items.length+')';
    const ic=document.createElement('span');ic.className='ic fold';for(const x of s.items.slice(0,4))ic.append(icon(x,isz()*0.36));
    b.append(ic,lb);b.onclick=()=>openFolder(s);return b;
  }
  const a=document.createElement('a');a.className='tile';a.title=s.title+(s.url?'\n'+s.url:'');
  if(okUrl(s.url)){a.href=s.url;if(newTab()){a.target='_blank';a.rel='noopener'}}
  else a.onclick=e=>{e.preventDefault();toast(s.url?$t('크롬 페이지는 확장에서만 열립니다.'):$t('주소가 없는 바로가기입니다.'))};
  a.append(icon(s,isz(),'ic'),lb);return a;
}
const newTab=()=>P.newTab??(innerWidth>=600&&CF.newtab);
const curGroup=()=>G.find(g=>g.id===CUR)||G[0];
function renderGroups(){
  const n=$('groups');n.hidden=G.length<2;if(n.hidden)return;
  n.replaceChildren(...G.map(g=>{const b=document.createElement('button');b.type='button';b.textContent=g.name;b.setAttribute('aria-current',g.id===CUR);b.onclick=()=>go(g.id);return b}));
  const on=n.querySelector('[aria-current=true]');on&&on.scrollIntoView({block:'nearest',inline:'center'});
}
function render(dir=0){
  applyLook();const g=curGroup(),grid=$('grid');
  grid.replaceChildren(...(g?g.items:[]).map(tile));
  if(dir){grid.classList.remove('in','r');void grid.offsetWidth;grid.classList.add('in');if(dir<0)grid.classList.add('r')}
  renderGroups();
}
function go(id,dir){
  if(!id||id===CUR)return;const a=G.findIndex(g=>g.id===CUR),b=G.findIndex(g=>g.id===id);
  CUR=id;localStorage.setItem('hntw:cur',id);render(dir||(b>a?1:-1));
}
const step=d=>{const i=G.findIndex(g=>g.id===CUR);if(G.length>1)go(G[(i+d+G.length)%G.length].id,d)};
function openFolder(f){$('fdName').textContent=f.title;$('fgrid').replaceChildren(...f.items.map(tile));$('fd').showModal()}
$('fdClose').onclick=()=>$('fd').close();
for(const d of ['fd','set','find'])$(d).addEventListener('click',e=>{if(e.target===$(d))$(d).close()}); // tap outside the panel
// swipe left / right on a phone = next / previous group
let sx=0,sy=0,st=0;
$('pages').addEventListener('touchstart',e=>{const t=e.touches[0];sx=t.clientX;sy=t.clientY;st=Date.now()},{passive:true});
$('pages').addEventListener('touchend',e=>{const t=e.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy;if(Date.now()-st<600&&Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.5)step(dx<0?1:-1)},{passive:true});

// mouse wheel / trackpad on a computer = next / previous group. A sideways scroll always switches; an up/down wheel
// switches when the page has nothing to scroll, or when the pointer is over the clock or the group buttons.
let wAcc=0,wIdle=0,wLock=false;
addEventListener('wheel',e=>{
  if(e.ctrlKey||document.querySelector('dialog[open]')||G.length<2)return;
  const x=Math.abs(e.deltaX)>Math.abs(e.deltaY),d=x?e.deltaX:e.deltaY;if(!d)return;
  const scrolls=document.documentElement.scrollHeight>innerHeight+2;
  if(!x&&scrolls&&!e.target.closest('#top,#groups'))return;
  e.preventDefault();
  const now=Date.now();if(now-wIdle>200){wAcc=0;wLock=false}wIdle=now; // a new gesture starts after a short pause
  if(wLock)return;                                             // one group per flick (trackpads keep sending momentum)
  wAcc+=e.deltaMode===1?d*33:d;
  if(Math.abs(wAcc)>=(x?60:40)){step(wAcc>0?1:-1);wAcc=0;wLock=true}
},{passive:false});

/* ---------- clock ---------- */
function tick(){
  const d=new Date(),c=CF.clock||DEF.clock;let h=d.getHours(),ap='';
  if(c.h12){ap=h<12?$t('오전'):$t('오후');h=h%12||12}
  const t=$('time');t.replaceChildren();
  if(ap){const s=document.createElement('span');s.className='ap';s.textContent=ap;t.append(s)}
  t.append((c.h12?String(h):pad(h))+':'+pad(d.getMinutes()));
  if(c.sec){const s=document.createElement('small');s.textContent=pad(d.getSeconds());t.append(s)}
  $('date').hidden=c.date===false;$('date').textContent=d.toLocaleDateString(LOC,{month:'long',day:'numeric',weekday:'long'});
}
setInterval(tick,1000);

/* ---------- find (type anywhere on a computer, the magnifier on a phone) ---------- */
const CHO='ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const chosung=s=>[...s].map(c=>{const k=c.charCodeAt(0)-0xAC00;return k>=0&&k<11172?CHO[Math.floor(k/588)]:c}).join('');
let FR=[],fsel=0;
function allShortcuts(){const o=[];for(const g of G)for(const s of g.items){if(s.type==='folder')for(const x of s.items)o.push({s:x,g});else o.push({s,g})}return o}
function openFind(v){const d=$('find');if(!d.open)d.showModal();$('fq').value=v||'';$('fq').focus();runFind()}
function runFind(){
  const q=$('fq').value.trim().toLowerCase().replace(/\s+/g,''),cho=/^[ㄱ-ㅎ]+$/.test(q);
  FR=!q?[]:allShortcuts().map(r=>{const t=(r.s.title||'').toLowerCase().replace(/\s+/g,''),u=(r.s.url||'').toLowerCase();
    let sc=t.startsWith(q)?3:t.includes(q)?2:cho&&chosung(t).includes(q)?2:u.replace(/^https?:\/\/(www\.)?/,'').includes(q)?1:0;if(r.g.id===CUR&&sc)sc+=0.5;return {...r,sc}})
    .filter(r=>r.sc).sort((a,b)=>b.sc-a.sc).slice(0,8);
  fsel=0;drawFind();
}
function drawFind(){
  const box=$('fr');if(!$('fq').value.trim()){box.replaceChildren();return}
  if(!FR.length){const p=document.createElement('p');p.textContent=$t('결과 없음');box.replaceChildren(p);return}
  box.replaceChildren(...FR.map((r,i)=>{const a=document.createElement('a');a.setAttribute('aria-selected',i===fsel);
    if(okUrl(r.s.url)){a.href=r.s.url;if(newTab()){a.target='_blank';a.rel='noopener'}}
    const tx=document.createElement('span'),t=document.createElement('div'),u=document.createElement('div'),g=document.createElement('span');
    t.className='t';t.textContent=r.s.title;u.className='u';u.textContent=(r.s.url||'').replace(/^https?:\/\//,'');g.className='g';g.textContent=r.g.name;tx.append(t,u);
    a.append(icon(r.s,36,'ic'),tx,g);a.onclick=()=>setTimeout(()=>$('find').close(),50);return a}));
}
$('fq').addEventListener('input',runFind);
$('fq').addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(FR.length){fsel=(fsel+(e.key==='ArrowDown'?1:-1)+FR.length)%FR.length;drawFind()}}
  else if(e.key==='Enter'&&FR[fsel]){e.preventDefault();const u=FR[fsel].s.url;if(okUrl(u)){$('find').close();(e.ctrlKey||newTab())?window.open(u,'_blank','noopener'):location.href=u}}
});
$('findBtn').onclick=()=>openFind('');
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){step(e.key==='ArrowRight'?1:-1);return}
  if(e.key.length===1&&e.key.trim()&&G.length){e.preventDefault();openFind(e.key)}
});

/* ---------- background ---------- */
async function bingInfo(i){
  const k='hntw:bing:'+i,day=new Date().toDateString();
  try{const c=JSON.parse(localStorage.getItem(k)||'null');if(c&&c.day===day)return c}catch{}
  const r=await fetch('https://bing.biturl.top/?resolution=UHD&format=json&index='+i+'&mkt='+(LANG==='ko'?'ko-KR':'en-US'));if(!r.ok)throw new Error('HTTP '+r.status);
  const j=await r.json();if(!j.url)throw new Error('no url');
  const v={day,url:j.url,copy:j.copyright||'',link:j.copyright_link||''};localStorage.setItem(k,JSON.stringify(v));return v;
}
let bgTok=0;
async function applyBg(){
  const tk=++bgTok,ph=$('photo'),cr=$('credit');$('dim').style.opacity=(P.dim??15)/100;
  const color=P.color||CF.bg&&CF.bg.color||'#2b4a6b';document.body.style.background=color;
  if(P.bg!=='bing'){ph.style.backgroundImage='';cr.hidden=true;return}
  try{
    const b=await bingInfo(P.bingIdx||0);if(tk!==bgTok)return;
    // a tall screen gets Bing's portrait crop of the same photo, a wide one the UHD version
    const url=innerHeight>innerWidth*1.1?b.url.replace(/_(UHD|\d+x\d+)\.jpg/,'_1080x1920.jpg'):b.url;
    await new Promise((res,rej)=>{const im=new Image();im.onload=res;im.onerror=rej;im.src=url});if(tk!==bgTok)return;
    ph.style.backgroundImage='url("'+url.replace(/"/g,'%22')+'")';cr.hidden=false;cr.textContent=b.copy;cr.href=okUrl(b.link)?b.link:'https://www.bing.com/';
  }catch(e){if(tk===bgTok){ph.style.backgroundImage='';cr.hidden=true;toast($t('오늘의 사진을 받지 못해 단색으로 보입니다.'))}}
}
// a phone's toolbar hiding / showing while scrolling changes only the height: nothing to redo then
let lastPortrait=innerHeight>innerWidth*1.1,lastW=innerWidth,rsT=0;
addEventListener('resize',()=>{clearTimeout(rsT);rsT=setTimeout(()=>{if(innerWidth===lastW)return;lastW=innerWidth;render();
  const p=innerHeight>innerWidth*1.1;if(p!==lastPortrait){lastPortrait=p;applyBg()}},150)});

/* ---------- settings ---------- */
function fillSet(){
  document.querySelectorAll('#bgKind button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===P.bg));
  $('bingRow').hidden=P.bg!=='bing';$('colorRow').hidden=P.bg==='bing';
  $('bgColor').value=P.color||CF.bg&&CF.bg.color||'#2b4a6b';$('dimR').value=P.dim??15;
  $('newTab').checked=newTab();$('showClock').checked=P.clock??CF.clock.show;
  const em=localStorage.getItem('hntw:email'),at=+(localStorage.getItem('hntw:at')||0);
  $('acct').textContent=DEMO?$t('미리보기 데이터'):(tok()||em?$t('로그인: ')+(em||'Google'):$t('로그인 안 됨 (저장된 내용 보는 중)'))+(at?' · '+$t('마지막으로 받은 때: ')+new Date(at).toLocaleString(LOC):'');
}
$('setBtn').onclick=()=>{fillSet();$('set').showModal()};
$('setClose').onclick=()=>$('set').close();
document.querySelectorAll('#bgKind button').forEach(b=>b.onclick=()=>{P.bg=b.dataset.v;savePrefs();fillSet();applyBg()});
$('bgPrev').onclick=()=>{P.bingIdx=Math.min(7,(P.bingIdx||0)+1);savePrefs();applyBg()};
$('bgNext').onclick=()=>{P.bingIdx=Math.max(0,(P.bingIdx||0)-1);savePrefs();applyBg()};
$('bgColor').oninput=()=>{P.color=$('bgColor').value;savePrefs();applyBg()};
$('dimR').oninput=()=>{P.dim=+$('dimR').value;savePrefs();$('dim').style.opacity=P.dim/100};
$('newTab').onchange=()=>{P.newTab=$('newTab').checked;savePrefs();render()};
$('showClock').onchange=()=>{P.clock=$('showClock').checked;savePrefs();applyLook()};
$('reload').onclick=()=>{$('set').close();sync(true)};
$('logout').onclick=async()=>{
  const t=tok();localStorage.removeItem(TK);localStorage.removeItem('hntw:email');localStorage.removeItem('hntw:at');await idb.del('data');
  if(t){try{await fetch('https://oauth2.googleapis.com/revoke?token='+encodeURIComponent(t.t),{method:'POST'})}catch(e){}}
  G=[];$('set').close();render();showLogin(true);toast($t('로그아웃했습니다. 이 기기에 저장된 내용도 지웠습니다.'));
};

/* ---------- sync ---------- */
let toastT=0;
function toast(m,ms=3500){const t=$('toast');t.textContent=m;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>t.hidden=true,ms)}
function state(m){$('state').hidden=!m;$('state').textContent=m||''}
function showLogin(on,err){$('login').hidden=!on;$('loginErr').textContent=err||'';$('top').style.display=on?'none':'';$('groups').hidden=on||G.length<2}
async function loadCache(){
  if(DEMO){try{return {data:{groups:JSON.parse(localStorage.getItem('hnt:groups')||'[]'),settings:JSON.parse(localStorage.getItem('hnt:settings')||'{}')},at:Date.now()}}catch{return null}}
  try{return await idb.get('data')}catch{return null}
}
let busy=false;
async function sync(manual){
  if(DEMO||busy)return;
  if(!tok()){if(manual)signIn(false);return}
  busy=true;$('syncBtn').classList.add('spin');if(manual)state($t('받는 중…'));
  try{
    const r=await pull();localStorage.setItem('hntw:at',Date.now());
    if(!localStorage.getItem('hntw:email'))whoami();
    if(r==='none'){showLogin(true,$t('Drive 에 아직 동기화된 내용이 없습니다. 크롬 확장 설정 → 동기화·백업에서 Google Drive 를 연결하세요.'));return}
    if(r==='new'){const c=await idb.get('data');if(c&&useData(c.data)){showLogin(false);render();tick();applyBg();if(manual)toast($t('새 내용을 받았습니다'))}}
    else if(manual)toast($t('최신입니다'));
  }catch(e){
    if(e instanceof AuthErr){if(manual)signIn(false);else if(!G.length)showLogin(true)}
    else toast($t('불러오지 못했습니다: ')+(e.message||e));
  }finally{busy=false;$('syncBtn').classList.remove('spin');state('')}
}
$('syncBtn').onclick=()=>sync(true);
$('loginBtn').onclick=()=>signIn(false);

/* ---------- start ---------- */
(async()=>{
  $('ver').textContent=VER;i18nDom();
  const ret=DEMO?null:takeReturn();
  const c=await loadCache();
  if(c&&c.data&&c.data.groups&&c.data.groups.length){if(!useData(c.data))return;render();tick();applyBg()}
  else{applyLook();tick();applyBg();if(!DEMO)showLogin(true)}
  if(DEMO)return;
  if(ret&&ret.error){
    const silentFail=/^(login_required|interaction_required|consent_required|account_selection_required)$/.test(ret.error);
    if(!silentFail||!G.length)showLogin(!G.length,ret.error==='access_denied'?$t('허용하지 않았습니다'):ret.error==='state'?$t('로그인 정보가 맞지 않습니다'):silentFail?'':$t('로그인하지 못했습니다: ')+ret.error);
    if(silentFail)sessionStorage.setItem('hntw:silent',Date.now());
    return;
  }
  if(tok()){await sync(false);return}
  // no token: with a saved copy, renew quietly once it is half a day old (one bounce through Google, no window);
  // never twice in one tab session if Google said a real sign-in is needed
  const age=Date.now()-(+(localStorage.getItem('hntw:at')||0));
  if(G.length&&age>12*3600e3&&!sessionStorage.getItem('hntw:silent')&&localStorage.getItem('hntw:email'))signIn(true);
})();
