/**
 * The script a client puts on their website:
 *   <script async src="https://<app>/api/a.js?k=pk_live_…" data-key="pk_live_…"></script>
 * With ?k= the server writes the site's running A/B tests into the script (see trackerWithInlineConfig), so a
 * first visit can apply its variant at once; plain /api/a.js (older snippets) works the same without that.
 * Plain ES5 so it runs on any visitor's browser, no cookies (the visitor id lives in localStorage),
 * and it never reads a password or card field. Keep it free of backticks and ${} (it is a string here).
 */
export const TRACKER_JS = String.raw`(function(){
var d=document,w=window,s=d.currentScript;
if(!s||w.__ashniva)return;w.__ashniva=1;
var key=s.getAttribute("data-key");if(!key)try{key=new URL(s.src).searchParams.get("k")}catch(e){}if(!key)return;
var INL=null;
if(navigator.doNotTrack==="1"&&!s.hasAttribute("data-ignore-dnt"))return;
var api=s.getAttribute("data-api")||(new URL(s.src).origin+"/api/collect");
var mem={};
function get(k){try{return localStorage.getItem(k)}catch(e){return mem[k]||null}}
function set(k,v){try{localStorage.setItem(k,v)}catch(e){mem[k]=v}}
var needConsent=s.hasAttribute("data-require-consent"),saved=get("_ash_c"),consent=!needConsent||saved==="1",denied=needConsent&&saved==="0";
/* ── Google Consent Mode v2 ──
   When the site uses Google Consent Mode (data-consent-mode on the script tag, or switched on in the site's settings),
   the visitor's choice (the banner, or ashniva("consent", yes/no)) is passed on to the site's Google tags as
   gtag("consent","update",{ad_storage,analytics_storage,ad_user_data,ad_personalization}); a stored choice is passed
   on at every page load. The defaults (denied in the EEA, UK and Switzerland) come from the snippet the site puts
   before its Google tag (consentDefaultsSnippet). Without gtag on the page the update goes to dataLayer, as gtag does. */
var cmOn=s.hasAttribute("data-consent-mode")||!!(INL&&INL.k===key&&INL.cm&&INL.cm!=="off");
function cmSend(yes){if(!cmOn)return;var v=yes?"granted":"denied",o={ad_storage:v,analytics_storage:v,ad_user_data:v,ad_personalization:v};
 try{if(typeof w.gtag==="function")w.gtag("consent","update",o);else{w.dataLayer=w.dataLayer||[];(function(){w.dataLayer.push(arguments)})("consent","update",o)}}catch(e){}}
if(saved==="1"||saved==="0")cmSend(saved==="1");
/* ── end Google Consent Mode ── */
if(denied)return;
function rid(){var a=new Uint8Array(12),c=w.crypto||w.msCrypto;if(c&&c.getRandomValues)c.getRandomValues(a);else for(var i=0;i<12;i++)a[i]=Math.floor(Math.random()*256);var o="";for(var j=0;j<12;j++)o+=("0"+a[j].toString(16)).slice(-2);return o}
var vid=get("_ash_v");if(!vid){vid=rid();set("_ash_v",vid)}
/* ── Server-side tracking (first-party endpoint, bot hints, Meta browser ids) ──
   data-endpoint="/_a": the site proxies /_a/* to this app, so the script, events and the visitor cookie are all first-party.
   The visitor id then lives in an HttpOnly cookie the server sets on the site's own domain; localStorage stays the fallback. */
var fpEp=s.getAttribute("data-endpoint");
if(fpEp&&/^\/[A-Za-z0-9_\/-]*$/.test(fpEp)&&fpEp.indexOf("//")<0){
 api=location.origin+fpEp.replace(/\/+$/,"")+"/collect";
 setTimeout(function(){if(!consent||denied||!w.fetch)return;
  fetch(api+"/id?k="+encodeURIComponent(key)+"&v="+encodeURIComponent(vid),{credentials:"same-origin",cache:"no-store"}).then(function(r){return r.json()}).then(function(j){
   if(j&&j.v&&/^[A-Za-z0-9_-]{8,40}$/.test(j.v)&&j.v!==vid){vid=j.v;set("_ash_v",vid)}}).catch(function(){})},0);
}
var botF=0;try{if(navigator.webdriver)botF|=1;if(w._phantom||w.callPhantom||w.__nightmare||w.domAutomation||w.domAutomationController)botF|=2}catch(e){}
function fbCk(n){try{var m=d.cookie.match(new RegExp("(?:^|; )"+n+"=([^;]*)"));return m?decodeURIComponent(m[1]):null}catch(e){return null}}
var queue0=queue;queue=function(ev){
 if(botF)ev.bf=botF;
 if(ev.t==="event"||ev.t==="identify"){var fb=fbCk("_fbp"),fc=fbCk("_fbc");if(fb)ev.fbp=fb.slice(0,120);if(fc)ev.fbc=fc.slice(0,300)}
 queue0(ev)};
/* ── end server-side tracking ── */
var QS={};try{var sp=new URLSearchParams(location.search);["utm_source","utm_medium","utm_campaign","utm_term","utm_content","gclid","fbclid","msclkid","ttclid","li_fat_id"].forEach(function(k){if(sp.get(k))QS[k]=sp.get(k)})}catch(e){}
/* ── Cross-domain tracking (linked domains) ──
   A link or form to one of the site's other domains carries _ash=<linker>.<click ms>. The linker is signed by the
   server for this visitor and visit (collect/config hands out a fresh one with each page load, good for 30 minutes,
   and again when it goes stale); the click time keeps a followed link good for 2 minutes. The page it opens removes
   the parameter from the address and sends it along; only once the server has checked it does that page take up the
   same visitor and visit (so it is not a new visit or a referral). One that does not check out is dropped. */
var LK="_ash",LD=null,lkP=null,lkT=null,lkBusy=0,LKID=/^[A-Za-z0-9_-]{8,40}$/;
(function(){try{
 var raw=null,keep=[],qs=location.search.replace(/^\?/,"").split("&");
 for(var i=0;i<qs.length;i++){if(!qs[i])continue;var eq=qs[i].indexOf("="),k=eq<0?qs[i]:qs[i].slice(0,eq);if(k===LK)raw=eq<0?"":decodeURIComponent(qs[i].slice(eq+1));else keep.push(qs[i])}
 if(raw===null)return;
 try{history.replaceState(history.state,"",location.pathname+(keep.length?"?"+keep.join("&"):"")+location.hash)}catch(e){}
 if(/^[A-Za-z0-9_-]{8,40}\.[A-Za-z0-9_-]{8,40}\.\d{13}\.[A-Za-z0-9_-]{16}\.\d{13}$/.test(raw))lkP=raw;
}catch(e){}})();
function lkLinked(h){if(!LD)return false;h=String(h||"").toLowerCase().replace(/^www\./,"");if(!h||h===location.hostname.toLowerCase().replace(/^www\./,""))return false;for(var i=0;i<LD.length;i++){var x=LD[i];if(h===x||h.slice(-x.length-1)==="."+x)return true}return false}
function lkGot(c){
 if(!c)return;
 if(c.ld)LD=c.ld.length?c.ld:null;
 if(typeof c.lt==="string"){var p=c.lt.split(".");lkT={v:p[0],s:p[1],t:Date.now(),k:c.lt}}
 if(!lkP||c.lv===undefined)return;
 var raw=lkP,ok=!!(c.lv&&LKID.test(c.lv.v)&&LKID.test(c.lv.s)),i,e,ss;lkP=null;
 if(ok){ss=session();vid=c.lv.v;set("_ash_v",vid);set("_ash_s",JSON.stringify({id:c.lv.s,t:Date.now(),q:QS,r:"",n:Math.max(1,ss.n||0),lk:1}))}
 for(i=0;i<batch.length;i++){e=batch[i];if(e.lk!==raw)continue;delete e.lk;
  if(ok){e.v=vid;e.s=c.lv.s;if(e.t==="pageview"){delete e.r;delete e.us;delete e.um;delete e.uc;delete e.ut;delete e.ucn;delete e.ci;delete e.cv}}}
}
function lkOk(){return !!(lkT&&lkT.v===vid&&lkT.s===session().id&&Date.now()-lkT.t<1740000)}
function lkRefresh(){if(lkBusy||!cfgP||!w.fetch||!consent||denied||!LD&&!lkP)return;lkBusy=1;
 fetch(cfgUrl(),{mode:"cors",credentials:"omit"}).then(function(r){return r.json()}).then(function(c){lkBusy=0;lkGot(c)}).catch(function(){lkBusy=0})}
function lkUrl(href){try{var u=new URL(href,location.href);if(!/^https?:$/.test(u.protocol)||!lkLinked(u.hostname))return null;
 if(!lkT||lkT.v!==vid||lkT.s!==session().id||Date.now()-lkT.t>1200000)lkRefresh();
 if(!lkOk())return null;u.searchParams.set(LK,lkT.k+"."+Date.now());return u}catch(e){return null}}
function lkLink(e){if(!consent||denied)return;var t=e.target,a=t&&t.closest?t.closest("a[href]"):null;if(!a)return;var u=lkUrl(a.href);if(u)a.href=u.href}
d.addEventListener("mousedown",lkLink,true);d.addEventListener("click",lkLink,true);d.addEventListener("keydown",function(e){if(e.key==="Enter")lkLink(e)},true);
try{d.addEventListener("touchstart",lkLink,{capture:true,passive:true})}catch(e){}
d.addEventListener("submit",function(e){
 if(!consent||denied)return;var f=e.target;if(!f||f.tagName!=="FORM")return;var u=lkUrl(f.getAttribute("action")||location.href);if(!u)return;
 if(String(f.getAttribute("method")||"get").toLowerCase()==="get"){var inp=null,els=f.elements||[];for(var i=0;i<els.length;i++)if(els[i].name===LK)inp=els[i];
  if(!inp){inp=d.createElement("input");inp.type="hidden";inp.name=LK;f.appendChild(inp)}inp.value=u.searchParams.get(LK)}
 else f.setAttribute("action",u.href);
},true);
/* One collect/config request per page load, shared by cross-domain tracking, A/B tests and session replay. The visitor
   and visit (for the signed linker) and a linker this page was opened with are only sent once there is consent. */
var cfgP=null;
function cfgUrl(){var u=rurl("collect/config")+"?k="+encodeURIComponent(key);if(consent&&!denied){u+="&v="+encodeURIComponent(vid)+"&s="+encodeURIComponent(session().id);if(lkP)u+="&lk="+encodeURIComponent(lkP)}return u}
function config(){if(!cfgP){cfgP=fetch(cfgUrl(),{mode:"cors",credentials:"omit"}).then(function(r){return r.json()});cfgP.then(lkGot,function(){})}return cfgP}
/* ── end cross-domain tracking ── */
function session(){
 var raw=get("_ash_s"),ss=null;try{ss=raw&&JSON.parse(raw)}catch(e){}
 var now=Date.now();
 if(!ss||now-ss.t>1800000||(QS.gclid||QS.fbclid||QS.utm_source)&&ss.q&&!sameQ(ss.q)){
  ss={id:rid(),t:now,q:QS,r:d.referrer||"",n:0};
 }
 ss.t=now;set("_ash_s",JSON.stringify(ss));return ss;
}
function sameQ(q){for(var k in QS)if(q[k]!==QS[k])return false;return true}
var batch=[],timer=null;
function flush(){
 if(!batch.length||!consent)return;
 var now=Date.now(),out=batch.splice(0,20);for(var i=0;i<out.length;i++){out[i].o=now-out[i].at;delete out[i].at}
 var body=JSON.stringify({k:key,e:out});
 try{if(navigator.sendBeacon&&navigator.sendBeacon(api,new Blob([body],{type:"text/plain"})))return}catch(e){}
 try{fetch(api,{method:"POST",body:body,headers:{"Content-Type":"text/plain"},keepalive:true,mode:"cors",credentials:"omit"})}catch(e){}
}
function queue(ev){
 if(denied)return;if(batch.length>=200)batch.shift();
 var ss=session();ev.v=vid;ev.s=ss.id;ev.at=Date.now();if(lkP)ev.lk=lkP;/* cross-domain */xTagEv(ev);/* A/B tests */batch.push(ev);
 if(batch.length>=10)flush();else if(!timer)timer=setTimeout(function(){timer=null;flush()},1500);
}
var cur=null;
function maxScroll(){var h=Math.max(d.documentElement.scrollHeight,d.body?d.body.scrollHeight:0),v=w.innerHeight||1;if(h<=v)return 100;return Math.min(100,Math.round(((w.pageYOffset||d.documentElement.scrollTop||0)+v)/h*100))}
function pageview(){
 xPage();/* A/B tests */
 var ss=session(),first=ss.n===0;ss.n++;set("_ash_s",JSON.stringify(ss));
 clicks=0;errs=0;callN=0;cur={path:location.pathname,start:Date.now(),active:0,since:d.hidden?0:Date.now(),scroll:maxScroll()};
 var ev={t:"pageview",p:location.pathname,ti:d.title};
 if(first){ev.r=ss.r;var q=ss.q||{};ev.us=q.utm_source;ev.um=q.utm_medium;ev.uc=q.utm_campaign;ev.ut=q.utm_term;ev.ucn=q.utm_content;
  var ids=["gclid","fbclid","msclkid","ttclid","li_fat_id"];for(var i=0;i<ids.length;i++)if(q[ids[i]]){ev.ci=ids[i];ev.cv=q[ids[i]];break}}
 ev.w=w.innerWidth;xPv=ev;queue(ev);
}
function leave(){
 if(!cur)return;
 if(cur.since){cur.active+=Date.now()-cur.since;cur.since=0}
 blurActive();sendVitals();queue({t:"leave",p:cur.path,ms:Math.min(cur.active,3600000),sc:Math.max(cur.scroll,maxScroll())});cur=null;
}
/* Clicks, frustration, errors and speed */
var clicks=0,recent=[],lastRage=0,mutated=false,errs=0,vitalsSent=false;
try{new MutationObserver(function(){mutated=true}).observe(d,{childList:true,attributes:true,subtree:true})}catch(e){}
function selOf(t){var parts=[],n=t,i=0;while(n&&n.tagName&&i<3&&n!==d.body){var p=n.tagName.toLowerCase();if(n.id&&!/\d{4,}/.test(n.id))p+="#"+String(n.id).slice(0,30);else if(n.classList&&n.classList[0]&&!/\d{4,}/.test(n.classList[0]))p+="."+String(n.classList[0]).slice(0,30);parts.unshift(p);if(n.id)break;n=n.parentElement;i++}return parts.join(" > ").slice(0,100)}
function textOf(t){
 if(/^(input|textarea|select|option)$/i.test(t.tagName)||t.isContentEditable)return null;
 if(t.closest&&t.closest("[data-ashniva-ignore],[data-ashniva-mask]"))return null;
 var x=(t.getAttribute&&t.getAttribute("aria-label"))||t.innerText||t.alt||"";x=String(x).replace(/\s+/g," ").trim().slice(0,40);
 return x&&!/@|\d{6,}/.test(x)?x:null}
function interactive(t){return !!(t.closest&&t.closest("a,button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[onclick]"))}
function cursorPointer(t){try{return getComputedStyle(t).cursor==="pointer"}catch(e){return false}}
d.addEventListener("click",function(e){
 var t=e.target;if(!cur||!t||!t.tagName||clicks>=60)return;clicks++;
 var de=d.documentElement,W=Math.max(de.scrollWidth,de.clientWidth,1),x=Math.round(e.pageX/W*1000)/10,y=Math.round(e.pageY),sel=selOf(t),path=location.pathname;
 queue({t:"click",p:path,pr:{x:x,y:y,sel:sel,txt:textOf(t),vw:w.innerWidth}});
 var now=Date.now();recent=recent.filter(function(c){return now-c.t<700});recent.push({t:now,x:e.clientX,y:e.clientY});
 var f=recent[0];
 if(recent.length>=3&&Math.abs(f.x-e.clientX)<40&&Math.abs(f.y-e.clientY)<40&&now-lastRage>2000){lastRage=now;queue({t:"event",n:"rage_click",p:path,pr:{x:x,y:y,sel:sel}})}
 else if(!interactive(t)&&cursorPointer(t)){mutated=false;setTimeout(function(){if(!mutated&&location.pathname===path)queue({t:"event",n:"dead_click",p:path,pr:{x:x,y:y,sel:sel}})},600)}
},true);
function onErr(msg,src,line){if(errs>=5||!cur)return;errs++;queue({t:"event",n:"js_error",p:location.pathname,pr:{msg:String(msg||"error").slice(0,160),src:String(src||"").split("?")[0].split("/").pop().slice(0,60),line:line||0}})}
w.addEventListener("error",function(e){if(e.target===w||!e.target||e.message)onErr(e.message,e.filename,e.lineno)});
w.addEventListener("unhandledrejection",function(e){var r=e.reason;onErr("Unhandled promise: "+(r&&r.message||r),"",0)});
var vit={lcp:null,cls:0,fcp:null,inp:null,ttfb:null};
function obs(type,fn,extra){try{var o=new PerformanceObserver(function(l){l.getEntries().forEach(fn)});var cfg={type:type,buffered:true};if(extra)for(var k in extra)cfg[k]=extra[k];o.observe(cfg)}catch(e){}}
obs("largest-contentful-paint",function(en){vit.lcp=Math.round(en.startTime)});
obs("layout-shift",function(en){if(!en.hadRecentInput)vit.cls+=en.value});
obs("paint",function(en){if(en.name==="first-contentful-paint")vit.fcp=Math.round(en.startTime)});
obs("event",function(en){if(en.interactionId>0&&(vit.inp==null||en.duration>vit.inp))vit.inp=Math.round(en.duration)},{durationThreshold:40});
try{var nav=performance.getEntriesByType("navigation")[0];if(nav&&nav.responseStart>0)vit.ttfb=Math.round(nav.responseStart)}catch(e){}
function sendVitals(){if(vitalsSent||vit.lcp==null&&vit.fcp==null)return;vitalsSent=true;queue({t:"event",n:"web_vitals",p:location.pathname,pr:{lcp:vit.lcp,cls:Math.round(vit.cls*1000)/1000,fcp:vit.fcp,inp:vit.inp,ttfb:vit.ttfb}})}
w.addEventListener("scroll",function(){if(cur){var m=maxScroll();if(m>cur.scroll)cur.scroll=m}},{passive:true});
d.addEventListener("visibilitychange",function(){
 if(d.hidden){if(cur){leave();flush()}}
 else if(!cur){cur={path:location.pathname,start:Date.now(),active:0,since:Date.now(),scroll:maxScroll(),resumed:1};clicks=0;errs=0}
});
w.addEventListener("pagehide",function(){leave();flush()});
function navigated(){if(cur&&cur.path===location.pathname)return;leave();pageview();swapN=0;swapSoon()}
["pushState","replaceState"].forEach(function(m){var o=history[m];history[m]=function(){var r=o.apply(this,arguments);setTimeout(navigated,0);return r}});
w.addEventListener("popstate",navigated);
/* Forms: which field people reach, how long they stay, where they give up. Never the values. */
var started={},fst={},ferrs=0;
function fid(f){var act="";try{act=new URL(f.action||location.href,location.href).pathname}catch(x){}return(f.id||f.getAttribute("name")||act||"form").slice(0,60)}
function fmeta(el){
 if(!el||!el.form||!el.tagName||!/^(input|select|textarea)$/i.test(el.tagName))return null;
 var f=el.form,t=(el.type||"").toLowerCase();
 if(f.hasAttribute("data-ashniva-ignore")||el.hasAttribute("data-ashniva-ignore")||/^(hidden|submit|button|reset|image|password|file)$/.test(t))return null;
 var n=((el.name||"")+" "+(el.id||"")+" "+(el.getAttribute("autocomplete")||"")).toLowerCase();
 if(/cc-|card|cvv|cvc|otp|ssn|aadhaar|pan/.test(n))return null;
 var name=(el.name||el.id||el.getAttribute("aria-label")||t||"field").slice(0,40),i=0;
 try{i=Array.prototype.indexOf.call(f.elements,el)}catch(e){}
 return{form:fid(f),field:name,i:i,box:t==="checkbox"||t==="radio"||t==="select-one"}}
var active=null;
d.addEventListener("focusin",function(e){
 var m=fmeta(e.target);if(!m||!cur)return;var k=location.pathname+"|"+m.form;
 if(!started[k]){started[k]=1;queue({t:"event",n:"form_start",p:location.pathname,pr:{form:m.form}})}
 var st=fst[k+"|"+m.field]||(fst[k+"|"+m.field]={n:0});st.n++;active={el:e.target,m:m,at:Date.now(),st:st}
},true);
function closeField(){
 if(!active)return;var a=active;active=null;
 var el=a.el,v=el.value,bad=false;try{bad=!!(v&&el.validity&&!el.validity.valid)}catch(e){}
 queue({t:"event",n:"form_field",p:location.pathname,pr:{form:a.m.form,field:a.m.field,i:a.m.i,ms:Math.min(Date.now()-a.at,600000),fix:a.st.n-1,blank:a.m.box?false:!v,err:bad}})}
function blurActive(){closeField()}
d.addEventListener("focusout",closeField,true);
d.addEventListener("invalid",function(e){var m=fmeta(e.target);if(!m||!cur||ferrs>=10)return;ferrs++;queue({t:"event",n:"form_error",p:location.pathname,pr:{form:m.form,field:m.field}})},true);
function field(f,re,types){var els=f.elements||[],i,e,t,n;for(i=0;i<els.length;i++){e=els[i];t=(e.type||"").toLowerCase();n=((e.name||"")+" "+(e.id||"")+" "+(e.getAttribute&&e.getAttribute("autocomplete")||"")).toLowerCase();
 if(t==="password"||/cc-|card|cvv|cvc|otp|ssn|aadhaar|pan/.test(n))continue;
 if((types.indexOf(t)>-1||re.test(n))&&e.value&&e.value.length<120&&!(e.hasAttribute&&e.hasAttribute("data-ashniva-ignore")))return e.value}return null}
d.addEventListener("submit",function(e){
 var f=e.target;if(!f||f.tagName!=="FORM"||f.hasAttribute("data-ashniva-ignore"))return;
 var em=field(f,/e-?mail/,["email"]),ph=field(f,/phone|mobile|tel|whatsapp|contact/,["tel"]);
 closeField();
 queue({t:"event",n:"form_submit",p:location.pathname,pr:{form:fid(f),fields:(f.elements||[]).length}});
 if(em||ph)queue({t:"identify",em:em,ph:ph});
 flush();
},true);
/* ── Partial form capture ──
   Only when the site has switched it on (pc: "ours" = our landing page forms, marked data-ashniva-partial; "all" =
   the site's own forms too) and the visitor has consented where the site asks for it. When a visitor typed into a
   form and leaves the page without sending it, the phone number or email they typed (never password, card, OTP or
   other sensitive fields, nor fields marked data-ashniva-ignore; see field()) goes to collect/partial once. */
var pcMode=INL&&INL.k===key&&INL.pc||"off",pcF=[];
if(w.fetch)setTimeout(function(){config().then(function(c){if(c&&typeof c.pc==="string")pcMode=c.pc}).catch(function(){})},0);
function pcOk(f){return !!f&&f.tagName==="FORM"&&!f.hasAttribute("data-ashniva-ignore")&&(pcMode==="all"||pcMode==="ours"&&f.hasAttribute("data-ashniva-partial"))}
function pcRec(f){for(var i=0;i<pcF.length;i++)if(pcF[i].f===f)return pcF[i];var r={f:f,sent:0,done:0};if(pcF.length<20)pcF.push(r);return r}
d.addEventListener("focusout",function(e){var el=e.target;if(el&&el.form&&pcMode!=="off")pcRec(el.form)},true);
d.addEventListener("submit",function(e){var f=e.target;if(f&&f.tagName==="FORM")pcRec(f).done=1},true);
function pcLeave(){
 if(pcMode==="off"||!consent||denied)return;
 for(var i=0;i<pcF.length;i++){var r=pcF[i];if(r.sent||r.done||!pcOk(r.f)||!d.documentElement.contains(r.f))continue;
  var em=field(r.f,/e-?mail/,["email"]),ph=field(r.f,/phone|mobile|tel|whatsapp/,["tel"]);
  if(em&&!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em))em=null;
  if(ph&&String(ph).replace(/\D/g,"").length<7)ph=null;
  if(!em&&!ph)continue;r.sent=1;
  var u=rurl("collect/partial"),body=JSON.stringify({k:key,v:vid,p:location.pathname,f:fid(r.f),em:em,ph:ph,own:r.f.hasAttribute("data-ashniva-partial")?1:0});
  try{if(navigator.sendBeacon&&navigator.sendBeacon(u,new Blob([body],{type:"text/plain"})))continue}catch(x){}
  try{fetch(u,{method:"POST",body:body,headers:{"Content-Type":"text/plain"},keepalive:true,mode:"cors",credentials:"omit"})}catch(x){}
 }}
w.addEventListener("pagehide",pcLeave);
d.addEventListener("visibilitychange",function(){if(d.hidden)pcLeave()});
/* ── end partial form capture ── */
function api2(cmd,a,b){
 if(cmd==="event"&&a)queue({t:"event",n:String(a).slice(0,80),p:location.pathname,pr:b&&typeof b==="object"?b:undefined});
 else if(cmd==="identify"&&a&&(a.email||a.phone)){queue({t:"identify",em:a.email||null,ph:a.phone||null});flush()}
 else if(cmd==="consent"){choose(!!a)}
}
var pre=w.ashniva&&w.ashniva.q;w.ashniva=function(){api2.apply(null,arguments)};
if(pre)for(var i=0;i<pre.length;i++)api2.apply(null,pre[i]);
/* Consent banner (only when data-require-consent and data-banner are set) */
function choose(yes){
 set("_ash_c",yes?"1":"0");cmSend(yes);/* Google Consent Mode */
 if(yes){consent=true;flush();startReplay();loadCalls();lkRefresh()}else{denied=true;consent=false;batch=[];stopReplay()}
}
function banner(){
 if(!needConsent||saved!==null||!s.hasAttribute("data-banner"))return;
 var b=d.createElement("div"),msg=s.getAttribute("data-banner-text")||"We use anonymous analytics to improve this site. Is that OK?";
 b.setAttribute("data-ashniva-ignore","");
 b.style.cssText="position:fixed;left:12px;right:12px;bottom:12px;max-width:520px;margin:0 auto;background:#fff;color:#222;border:1px solid #ddd;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.15);padding:14px 16px;font:14px/1.4 system-ui,sans-serif;z-index:2147483000;display:flex;gap:12px;align-items:center;flex-wrap:wrap";
 var t=d.createElement("span");t.style.flex="1 1 220px";t.textContent=msg;b.appendChild(t);
 function btn(label,yes,primary){var x=d.createElement("button");x.type="button";x.textContent=label;x.style.cssText="cursor:pointer;border-radius:8px;padding:8px 14px;font:inherit;border:1px solid "+(primary?"#222":"#ccc")+";background:"+(primary?"#222":"#fff")+";color:"+(primary?"#fff":"#222");x.onclick=function(){choose(yes);b.parentNode&&b.parentNode.removeChild(b)};return x}
 b.appendChild(btn(s.getAttribute("data-banner-no")||"No thanks",false,false));b.appendChild(btn(s.getAttribute("data-banner-yes")||"Accept",true,true));
 d.body.appendChild(b)}
if(d.body)banner();else d.addEventListener("DOMContentLoaded",banner);
/* Calls and WhatsApp: taps on phone and WhatsApp links. Only the number in the link is sent, never anything the visitor typed. */
var callN=0;
function waNum(u){var m=/(?:wa\.me\/|[?&]phone=)\+?(\d{7,15})/i.exec(u);return m?m[1]:null}
d.addEventListener("click",function(e){
 var t=e.target,a=t&&t.closest?t.closest("a[href]"):null;if(!a||callN>=10)return;
 var h=String(a.getAttribute("href")||"").trim(),l=h.toLowerCase(),kind=null,num=null,host=null;
 if(l.indexOf("tel:")===0){kind="call_click";num=h.slice(4).replace(/[^\d+]/g,"").slice(0,20)||null}
 else if(l.indexOf("whatsapp:")===0){kind="whatsapp_click";host="whatsapp";num=waNum(h)}
 else{try{var u=new URL(h,location.href),hn=u.hostname.toLowerCase();if(/^(wa\.me|wa\.link|api\.whatsapp\.com|web\.whatsapp\.com|chat\.whatsapp\.com|whatsapp\.com)$/.test(hn)){kind="whatsapp_click";host=hn;num=waNum(u.href)}}catch(x){}}
 if(!kind)return;callN++;
 var ss=session(),q=ss.q||{},ci=null,ids=["gclid","fbclid","msclkid","ttclid","li_fat_id"];
 for(var i=0;i<ids.length;i++)if(q[ids[i]]){ci=ids[i];break}
 queue({t:"event",n:kind,p:location.pathname,us:q.utm_source,um:q.utm_medium,uc:q.utm_campaign,ci:ci,pr:{num:num,host:host}});
 flush();
},true);
/* Call tracking: when the site owner has set up tracking numbers, this visit sees its own number in place of the main one */
var cn=null,callsAsked=false,swapT=null,swapN=0,swapObs=null;
function dg(x){return String(x||"").replace(/\D/g,"")}
function samePhone(x,main){var a=dg(x);return a.length>=7&&a.slice(-10)===main}
function swapIn(root,main,num,sel){
 var tel=num.replace(/[^\d+]/g,""),links=root.querySelectorAll?root.querySelectorAll("a[href]"):[],i,x;
 for(i=0;i<links.length;i++){x=links[i];var hr=String(x.getAttribute("href")||"");if(hr.toLowerCase().indexOf("tel:")===0&&(sel||samePhone(hr.slice(4),main)))x.setAttribute("href","tel:"+tel)}
 if(root.nodeType===1&&root.tagName==="A"&&sel&&String(root.getAttribute("href")||"").toLowerCase().indexOf("tel:")===0)root.setAttribute("href","tel:"+tel);
 var w2=d.createTreeWalker(root,4,null,false),nodes=[],n2,hit=false;
 while((n2=w2.nextNode())){var pe=n2.parentNode;if(pe&&/^(script|style|textarea|noscript)$/i.test(pe.tagName||"")||pe&&pe.isContentEditable)continue;if(/\d{7}|\d[\d\s().-]{5,}\d/.test(n2.nodeValue))nodes.push(n2)}
 for(i=0;i<nodes.length;i++){
  var v=nodes[i].nodeValue,nv=v.replace(/\+?\d[\d\s().-]{5,}\d/g,function(m){if(samePhone(m,main)){hit=true;return num}return m});
  if(nv!==v)nodes[i].nodeValue=nv}
 if(sel&&!hit&&root.nodeType===1&&!root.children.length&&dg(root.textContent).length>=7)root.textContent=num;
}
function swapNow(){
 if(!cn||!cn.num||!cn.main||!d.body)return;
 var main=dg(cn.main).slice(-10);if(main.length<7||main===dg(cn.num).slice(-10))return;
 swapN++;
 if(cn.sel){var els=[];try{els=d.querySelectorAll(cn.sel)}catch(e){}for(var i=0;i<els.length;i++)swapIn(els[i],main,cn.num,true)}
 else swapIn(d.body,main,cn.num,false);
 if(swapObs)try{swapObs.takeRecords()}catch(e){}
}
function swapSoon(){if(!cn||swapN>40)return;clearTimeout(swapT);swapT=setTimeout(swapNow,d.readyState==="loading"?300:80)}
function loadCalls(){
 if(!consent||denied||!w.fetch||callsAsked)return;
 var ss=session();
 if(ss.cn!==undefined){cn=ss.cn||null;callsAsked=true;if(cn)startSwap();return}
 callsAsked=true;
 var q=ss.q||{},ci=null,ids=["gclid","fbclid","msclkid","ttclid","li_fat_id"];
 for(var i=0;i<ids.length;i++)if(q[ids[i]]){ci=ids[i];break}
 fetch(rurl("collect/calls"),{method:"POST",body:JSON.stringify({k:key,v:vid,s:ss.id,us:q.utm_source,um:q.utm_medium,uc:q.utm_campaign,ci:ci,r:ss.r}),headers:{"Content-Type":"text/plain"},mode:"cors",credentials:"omit"})
 .then(function(r){return r.json()}).then(function(c){
  var s2=session();s2.cn=c&&c.num&&c.main?{num:c.num,main:c.main,sel:c.sel||""}:0;set("_ash_s",JSON.stringify(s2));
  cn=s2.cn||null;if(cn)startSwap();
 }).catch(function(){});
}
function startSwap(){
 swapSoon();d.addEventListener("DOMContentLoaded",swapSoon);w.addEventListener("load",swapSoon);
 try{swapObs=new MutationObserver(swapSoon);swapObs.observe(d.documentElement,{childList:true,subtree:true})}catch(e){}
}
/* ── A/B tests ──
   Running tests come from collect/config. A visitor's variant comes from a hash of their id and the test's id, so it
   never changes. A variant only changes text and attributes (never HTML or script), or sends the visitor to another
   page of the same site. A page known to have a test is hidden for at most 300ms so the original does not flash; the
   list comes inline with a.js?k=<key> (so a first visit knows it too), else from the last visit, else from config.
   Page views of the page under test, and goal events, carry pr.exp = "<test>:<variant>" (comma separated). When the
   page view went out before the script knew the page was under test, an "ab_view" event carries the tag instead.
   A test's page may have other addresses (x.a, "<host><path>": a landing page on a custom domain); opened there, a
   split-URL variant uses its address on that domain (v.ra) so the visitor stays on it.
   Variants are applied before consent on sites that ask for it; nothing is sent until the visitor agrees. */
var xs=null,xTag=null,xCh=[],xAF=null,xGo=null,xPv=null;
function xNorm(p){p=String(p||"/");return p.length>1?p.replace(/\/+$/,""):p}
function xAt(x){var p=xNorm(location.pathname),h,i;if(!x)return 0;if(xNorm(x.p)===p)return 1;if(x.a){h=location.hostname.toLowerCase()+p;for(i=0;i<x.a.length;i++)if(x.a[i]===h)return 2}return 0}
function xHash(t){var h=7;for(var i=0;i<t.length;i++)h=(h*31+t.charCodeAt(i))%2147483647;return h%100}
function xPick(x){var b=xHash(vid+"|"+x.id),acc=0;for(var i=0;i<x.v.length;i++){acc+=x.v[i].w;if(b<acc)return x.v[i]}return x.v[0]}
function xSeen(){var o=null;try{o=JSON.parse(get("_ash_xa")||"null")}catch(e){}return o&&typeof o==="object"?o:{}}
function xAll(){var o=xSeen(),t=[],k,i,on;for(k in o){if(!/^[a-z0-9]{8,40}$/.test(k)||!/^[a-d]$/.test(o[k]))continue;if(xs){on=false;for(i=0;i<xs.length;i++)if(xs[i]&&xs[i].id===k)on=true;if(!on)continue}t.push(k+":"+o[k])}return t.length?t.slice(0,5).join(","):null}
function xTagEv(ev){
 var t=ev.t==="pageview"?xTag:ev.t==="event"&&!/^(rage_click|dead_click|js_error|web_vitals|form_start|form_field|form_error|ab_view)$/.test(ev.n||"")?xAll():null;
 if(!t)return;var pr={};if(ev.pr)for(var k in ev.pr)pr[k]=ev.pr[k];pr.exp=t;ev.pr=pr}
function xSet(el,c){
 if(c.k==="text"){if(el.textContent!==c.v)el.textContent=c.v}
 else if(c.k==="hide"){if(el.style.display!=="none")el.style.setProperty("display","none","important")}
 else if(c.k==="href"&&/^(https?:\/\/|\/(?!\/))/i.test(c.v)&&el.getAttribute("href")!==c.v)el.setAttribute("href",c.v)}
function xHide(){if(xAF)return;xAF=d.createElement("style");xAF.textContent="body{opacity:0!important}";(d.head||d.documentElement).appendChild(xAF);setTimeout(xShow,300)}
function xShow(){if(xAF&&xAF.parentNode)xAF.parentNode.removeChild(xAF);xAF=null}
function xApply(){
 for(var i=0;i<xCh.length;i++){var els=[];try{els=d.querySelectorAll(xCh[i].s)}catch(e){}for(var j=0;j<els.length;j++)xSet(els[j],xCh[i])}
 if(!xGo&&d.readyState!=="loading")xShow()}
function xPage(){
 xTag=null;xCh=[];if(!xs||!xs.length)return;
 var path=xNorm(location.pathname),tags=[],seen=xSeen(),go=null;
 for(var i=0;i<xs.length&&tags.length<5;i++){var x=xs[i],at=xAt(x);if(!at||!x.v||!x.v.length)continue;var v=xPick(x),r=at===2&&v.ra?v.ra:v.r;tags.push(x.id+":"+v.k);seen[x.id]=v.k;
  if(r){if(!go)try{var u=new URL(r,location.href);if(/^https?:$/.test(u.protocol)&&xNorm(u.pathname)!==path){if(!u.search&&location.search)u.search=location.search;go=u.href}}catch(e){}}
  else if(v.c)for(var j=0;j<v.c.length;j++)xCh.push(v.c[j])}
 if(!tags.length)return;
 set("_ash_xa",JSON.stringify(seen));xTag=tags.join(",");
 if(go&&!xGo){xGo=go;setTimeout(function(){flush();location.replace(xGo)},0)}
 xApply();setTimeout(xApply,300)}
function xStart(){
 var c=null,i;
 if(INL&&INL.k===key&&INL.x){xs=INL.x;set("_ash_x",JSON.stringify({t:Date.now(),x:xs}))}
 else{try{c=JSON.parse(get("_ash_x")||"null")}catch(e){}if(c&&c.x&&Date.now()-c.t<86400000)xs=c.x}
 if(xs)for(i=0;i<xs.length;i++)if(xAt(xs[i])){xHide();break}
 d.addEventListener("DOMContentLoaded",xApply);w.addEventListener("load",xApply);
 if(!w.fetch)return;
 config().then(function(c2){
  var list=c2&&c2.x&&c2.x.length?c2.x:[],before=JSON.stringify(xs||[]),old=xTag;
  set("_ash_x",JSON.stringify({t:Date.now(),x:list}));xs=list;
  if(JSON.stringify(list)!==before){xPage();if(xTag!==old)xLate()}
  xApply();
 }).catch(function(){xShow()});
}
function xLate(){
 var k,e,found=false;
 for(k=0;k<batch.length;k++){e=batch[k];if(e.t==="pageview"&&e.p===location.pathname){if(e.pr)delete e.pr.exp;xTagEv(e);found=true}}
 if(!found&&xTag&&xPv&&xPv.p===location.pathname)queue({t:"event",n:"ab_view",p:location.pathname,pr:{exp:xTag}})}
xStart();
/* ── end A/B tests ── */
/* Session replay: the recorder is fetched only when the site owner has switched it on, and inputs are always masked */
var rb=[],rt=null,rstop=null,replayAsked=false;
function rurl(p){return api.replace(/collect$/,p)}
function rflush(beacon){
 if(!rb.length)return;var ev=rb;rb=[];
 var body=JSON.stringify({k:key,s:session().id,v:vid,e:ev});if(body.length>1900000)return;
 var u=rurl("collect/replay");
 if(beacon&&body.length<60000&&navigator.sendBeacon){try{if(navigator.sendBeacon(u,new Blob([body],{type:"text/plain"})))return}catch(e){}}
 try{fetch(u,{method:"POST",body:body,headers:{"Content-Type":"text/plain"},keepalive:body.length<60000,mode:"cors",credentials:"omit"})}catch(e){}
}
function stopReplay(){if(rstop){try{rstop()}catch(e){}rstop=null}rb=[]}
function startReplay(){
 if(replayAsked||!consent||denied||!w.fetch)return;replayAsked=true;
 config().then(function(c){/* the page's one config request */
  if(!c||!c.replay)return;
  var ss=session();if(ss.rp===undefined){ss.rp=Math.random()*100<(c.pct||100)?1:0;set("_ash_s",JSON.stringify(ss))}
  if(!ss.rp)return;
  var sc=d.createElement("script");sc.async=true;sc.src=rurl("r.js");
  sc.onload=function(){
   var rec=w.rrwebRecord;if(rec&&rec.record)rec=rec.record;if(typeof rec!=="function")return;
   rstop=rec({emit:function(e){if(!consent)return;rb.push(e);if(!rt)rt=setTimeout(function(){rt=null;rflush(false)},3000)},
    maskAllInputs:true,maskTextSelector:"[data-ashniva-mask],[data-ashniva-mask] *",blockSelector:"[data-ashniva-ignore]",
    sampling:{scroll:200,mousemove:100,input:"last"},recordCanvas:false,collectFonts:false,inlineStylesheet:true});
  };
  d.head.appendChild(sc);
 }).catch(function(){});
}
w.addEventListener("pagehide",function(){rflush(true)});
d.addEventListener("visibilitychange",function(){if(d.hidden)rflush(true)});
startReplay();
loadCalls();
pageview();
})();`;

/**
 * The script with the site's running A/B tests written in (served for a.js?k=<key>), so a first visit can apply its
 * variant before the config request returns. JSON is escaped so it is safe even when pasted inside a <script> tag.
 */
export function trackerWithInlineConfig(cfg: { k: string; x: unknown; pc?: string; cm?: string }): string {
  const json = JSON.stringify(cfg).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return TRACKER_JS.replace("var INL=null;", () => `var INL=${json};`);
}
