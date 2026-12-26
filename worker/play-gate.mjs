// KGS issues a separate, short-lived credential for this game only.
// Never forward the KGS class cookie, a PIN, or a client-supplied member ID.
const KGS='https://kgs01.yosuke-gw.workers.dev';
const GAME='sabage', COOKIE='__Host-sabage_session', SECRET='KGS_SABAGE_INTEGRATION_SECRET';
const portal=KGS+'/api/play/'+GAME;
const valid=t=>/^gp1_[A-Za-z0-9_-]{39}$/.test(t||'');
const noStore={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};
const deny=(status=401)=>Response.json({error:'KGSのプレイ時間を確認してください。'},{status,headers:noStore});
const enter=()=>new Response(null,{status:303,headers:{...noStore,Location:portal}});
function session(req){
  const tokens=(req.headers.get('Cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));
  return tokens.length===1?tokens[0].slice(COOKIE.length+1):'';
}
async function check(env,token){
  const david=GAME==='david-survivor';
  const path=david?'/api/play/check-david':'/api/integrations/'+GAME+'/verify';
  const headers={'Content-Type':'application/json'};
  if(!david){
    if(!env[SECRET])throw Error('Missing game binding');
    headers.Authorization='Bearer '+env[SECRET];
  }
  const request=new Request(KGS+path,{method:'POST',headers,body:JSON.stringify({token}),redirect:'manual'});
  const service=env.KGS_AUTH||env.KGS_IDENTITY;
  const r=await (service?service.fetch(request):fetch(request));
  if(r.status===401)return 0;
  if(!r.ok)throw Error('KGS unavailable');
  const end=Date.parse((await r.json()).expiresAt);
  return Number.isFinite(end)&&end>Date.now()&&end<=Date.now()+610000?end:0;
}

// Wall time accounts for device sleep. Monotonic time prevents a clock change
// from extending the session. The game server independently enforces expiry.
const CLOCK_SCRIPT=`(function clock(){
  const tag=document.currentScript,ttl=Number(tag.dataset.ttl),url=tag.dataset.portal;
  const start=performance.now(),wall=Date.now(),label=document.createElement('span');
  label.setAttribute('role','timer');
  label.setAttribute('aria-label','残りプレイ時間');
  label.style.cssText='position:fixed;z-index:2147483647;left:50%;transform:translateX(-50%);top:max(4px,env(safe-area-inset-top));pointer-events:none;user-select:none;padding:3px 10px;border-radius:14px;background:#0c2236d9;color:white;font:700 12px/16px system-ui;font-variant-numeric:tabular-nums;box-shadow:0 1px 6px #0002';
  let stopped=false;
  function stop(to){
    if(stopped)return;
    stopped=true;
    document.exitPointerLock?.();
    if(document.body)document.body.replaceChildren();
    location.replace(to);
  }
  function tick(){
    const left=ttl-Math.max(performance.now()-start,Date.now()-wall);
    if(!(left>0))return stop(url+'?ended');
    const s=Math.ceil(left/1000);
    label.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
    if(s<=60)label.style.background='#a62a15';
    const root=document.fullscreenElement||document.body;
    if(root&&label.parentNode!==root)root.append(label);
  }
  document.addEventListener('visibilitychange',tick);
  document.addEventListener('fullscreenchange',tick);
  addEventListener('pageshow',e=>{if(e.persisted)location.reload();else tick()});
  addEventListener('DOMContentLoaded',tick);
  document.addEventListener('click',e=>{
    if(e.target?.closest?.('#logout,[data-action="logout"],#signOut,#logoutButton,#logout-button')){
      setTimeout(()=>stop('https://kgs01.yosuke-gw.workers.dev/#links'),400);
    }
  },true);
  setInterval(tick,400);
  tick();
})();`;

export async function playGate(request,env,next){
  // A paused program must leave the game's original authentication intact.
  if(env?.KGS_GAME_PASS_ENABLED!=='1')return next();
  const url=new URL(request.url),p=url.pathname;
  if(p==='/api/kgs-play/clock.js')return new Response(CLOCK_SCRIPT,{
    headers:{...noStore,'Content-Type':'text/javascript; charset=utf-8','X-Content-Type-Options':'nosniff'}});
  if(p==='/api/kgs-play'){
    if(request.method!=='POST'||request.headers.get('Origin')!==KGS||
       request.headers.get('Content-Type')?.split(';')[0]!=='application/x-www-form-urlencoded'||
       Number(request.headers.get('Content-Length')||0)>128)return deny(403);
    const form=new URLSearchParams(await request.text()),token=form.get('token');
    if(!valid(token)||Array.from(form).length!==1)return deny(400);
    // The first GET verifies the game and expiry before serving any HTML.
    return new Response(null,{status:303,headers:{...noStore,Location:url.origin+'/',
      'Set-Cookie':COOKIE+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600'}});
  }
  if(p==='/api/health'||p==='/api/presence/public'||p==='/api/play-metrics')return next();
  const doc=p==='/'||p==='/index'||p==='/index.html'||p==='/login'||
    (GAME==='two-player'&&/^\/(color|kabu|rocket|rooftop|sky|solo|submarine|trace|war)(?:\.html|\/)?$/.test(p));
  const token=session(request);
  if(!valid(token))return doc?enter():deny();
  if(p.endsWith('/login')&&request.method==='POST')return deny(403);
  // Existing authenticated game APIs verify the scoped credential themselves.
  if(!doc&&GAME!=='david-survivor')return next();
  let until;
  try{until=await check(env,token)}catch{return new Response('KGSに接続できません。再読み込みしてください。',{status:503,headers:{...noStore,'Content-Type':'text/plain; charset=utf-8'}})}
  if(!until)return doc?enter():deny();
  if(!doc)return next();
  const r=await (env.ASSETS&&GAME!=='david-survivor'?env.ASSETS.fetch(new Request(GAME==='two-player'?url.href:url.origin+'/')):next());
  if(!r.ok||!r.headers.get('Content-Type')?.includes('text/html'))return r;
  const body=await r.text(),headers=new Headers(r.headers);
  for(const h of ['Content-Length','Content-Encoding','ETag','Last-Modified','Accept-Ranges','Content-Range'])headers.delete(h);
  headers.set('Cache-Control','private, no-store');
  headers.set('Vary','Cookie');
  const script='<script data-portal="'+portal+'" data-ttl="'+Math.max(0,until-Date.now())+'" src="/api/kgs-play/clock.js"></script>';
  if(!/<head\b[^>]*>/i.test(body))return deny(503);
  return new Response(request.method==='HEAD'?null:body.replace(/<head\b[^>]*>/i,m=>m+script),{headers});
}
