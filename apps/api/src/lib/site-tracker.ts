/**
 * The script a client puts on their website:
 *   <script async src="https://<app>/api/a.js" data-key="pk_live_…"></script>
 * Plain ES5 so it runs on any visitor's browser, no cookies (the visitor id lives in localStorage),
 * and it never reads a password or card field. Keep it free of backticks and ${} (it is a string here).
 */
export const TRACKER_JS = String.raw`(function(){
var d=document,w=window,s=d.currentScript;
if(!s||w.__ashniva)return;w.__ashniva=1;
var key=s.getAttribute("data-key");if(!key)return;
if(navigator.doNotTrack==="1"&&!s.hasAttribute("data-ignore-dnt"))return;
var api=s.getAttribute("data-api")||(new URL(s.src).origin+"/api/collect");
var mem={};
function get(k){try{return localStorage.getItem(k)}catch(e){return mem[k]||null}}
function set(k,v){try{localStorage.setItem(k,v)}catch(e){mem[k]=v}}
var needConsent=s.hasAttribute("data-require-consent"),saved=get("_ash_c"),consent=!needConsent||saved==="1",denied=needConsent&&saved==="0";
if(denied)return;
function rid(){var a=new Uint8Array(12),c=w.crypto||w.msCrypto;if(c&&c.getRandomValues)c.getRandomValues(a);else for(var i=0;i<12;i++)a[i]=Math.floor(Math.random()*256);var o="";for(var j=0;j<12;j++)o+=("0"+a[j].toString(16)).slice(-2);return o}
var vid=get("_ash_v");if(!vid){vid=rid();set("_ash_v",vid)}
var QS={};try{var sp=new URLSearchParams(location.search);["utm_source","utm_medium","utm_campaign","utm_term","utm_content","gclid","fbclid","msclkid","ttclid","li_fat_id"].forEach(function(k){if(sp.get(k))QS[k]=sp.get(k)})}catch(e){}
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
 var ss=session();ev.v=vid;ev.s=ss.id;ev.at=Date.now();batch.push(ev);
 if(batch.length>=10)flush();else if(!timer)timer=setTimeout(function(){timer=null;flush()},1500);
}
var cur=null;
function maxScroll(){var h=Math.max(d.documentElement.scrollHeight,d.body?d.body.scrollHeight:0),v=w.innerHeight||1;if(h<=v)return 100;return Math.min(100,Math.round(((w.pageYOffset||d.documentElement.scrollTop||0)+v)/h*100))}
function pageview(){
 var ss=session(),first=ss.n===0;ss.n++;set("_ash_s",JSON.stringify(ss));
 clicks=0;errs=0;cur={path:location.pathname,start:Date.now(),active:0,since:d.hidden?0:Date.now(),scroll:maxScroll()};
 var ev={t:"pageview",p:location.pathname,ti:d.title};
 if(first){ev.r=ss.r;var q=ss.q||{};ev.us=q.utm_source;ev.um=q.utm_medium;ev.uc=q.utm_campaign;ev.ut=q.utm_term;ev.ucn=q.utm_content;
  var ids=["gclid","fbclid","msclkid","ttclid","li_fat_id"];for(var i=0;i<ids.length;i++)if(q[ids[i]]){ev.ci=ids[i];ev.cv=q[ids[i]];break}}
 ev.w=w.innerWidth;queue(ev);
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
function navigated(){if(cur&&cur.path===location.pathname)return;leave();pageview()}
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
function api2(cmd,a,b){
 if(cmd==="event"&&a)queue({t:"event",n:String(a).slice(0,80),p:location.pathname,pr:b&&typeof b==="object"?b:undefined});
 else if(cmd==="identify"&&a&&(a.email||a.phone)){queue({t:"identify",em:a.email||null,ph:a.phone||null});flush()}
 else if(cmd==="consent"){choose(!!a)}
}
var pre=w.ashniva&&w.ashniva.q;w.ashniva=function(){api2.apply(null,arguments)};
if(pre)for(var i=0;i<pre.length;i++)api2.apply(null,pre[i]);
/* Consent banner (only when data-require-consent and data-banner are set) */
function choose(yes){
 set("_ash_c",yes?"1":"0");
 if(yes){consent=true;flush();startReplay()}else{denied=true;consent=false;batch=[];stopReplay()}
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
 fetch(rurl("collect/config?k="+encodeURIComponent(key)),{mode:"cors",credentials:"omit"}).then(function(r){return r.json()}).then(function(c){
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
pageview();
})();`;
