/**
 * Landing pages: turns a page's blocks into one fast, self-contained HTML document.
 *
 * Safety: every value a person typed is written as escaped text or an escaped attribute; nothing is ever written
 * as HTML or script. Links and images were checked by the schema (https, same-site paths, #anchors, tel:, mailto:)
 * and are checked again here. The only scripts are ours (form handling, the tracker, the consent defaults and an
 * optional Google tag), each carrying the response's CSP nonce.
 */
import {
  LANDING_FONTS,
  LANDING_TRACKING_PARAMS,
  consentDefaultsSnippet,
  isSafeHref,
  isSafeImageUrl,
  type ConsentModeSetting,
  type LandingBlock,
  type LandingContent,
  type LandingField,
  type LandingFormBlock,
} from "@ashniva/shared";

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };
/** Escapes text and attribute values. */
export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"'`]/g, (c) => ESC[c]!);
/** JSON inside a <script>: safe even if a value contains </script> or line separators. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

const safeHref = (v: string) => (v && isSafeHref(v) ? v : "");
const safeImg = (v: string) => (v && isSafeImageUrl(v) ? v : "");

const paragraphs = (body: string) =>
  body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");

function waLink(number: string, message: string) {
  return `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

export interface RenderInput {
  pageId: string;
  title: string;
  content: LandingContent;
  /** Absolute canonical address of the page */
  canonicalUrl: string;
  /** Base for making uploaded image paths absolute (og:image) */
  baseUrl: string;
  nonce: string;
  /** Signed render time for the time-to-submit check */
  ts: string;
  /** The linked tracked site, when there is one */
  property: { publicKey: string; consentMode: ConsentModeSetting; partialCapture: string } | null;
  /** Editor preview: no scripts, forms do nothing */
  preview?: boolean;
}

const heading = (_b: { id: string }, text: string, level: "h1" | "h2" = "h2") => (text ? `<${level} data-part="heading">${esc(text)}</${level}>` : "");
const button = (label: string, href: string, cls = "lp-btn", extra = "") => {
  const h = safeHref(href);
  if (!label || !h) return "";
  const external = /^https?:/.test(h) ? ' rel="noopener"' : "";
  return `<a class="${cls}" data-part="button" href="${esc(h)}"${external}${extra}>${esc(label)}</a>`;
};

function fieldHtml(formId: string, f: LandingField, otp: boolean): string {
  const id = `f-${formId}-${f.name}`;
  const req = f.required ? " required" : "";
  const label = `<label for="${esc(id)}">${esc(f.label)}${f.required ? ' <span class="lp-req" aria-hidden="true">*</span>' : ""}</label>`;
  const ph = f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : "";
  switch (f.type) {
    case "name":
      return `<div class="lp-field">${label}<input id="${esc(id)}" name="${esc(f.name)}" type="text" autocomplete="name" maxlength="200"${ph}${req}></div>`;
    case "email":
      return `<div class="lp-field">${label}<input id="${esc(id)}" name="${esc(f.name)}" type="email" autocomplete="email" maxlength="200"${ph}${req}></div>`;
    case "phone":
      return `<div class="lp-field">${label}<input id="${esc(id)}" name="${esc(f.name)}" type="tel" autocomplete="tel" inputmode="tel" maxlength="30" pattern="[0-9+() -]{7,30}"${ph}${req}${otp ? ' data-otp-phone=""' : ""}>${
        otp
          ? `<div class="lp-otp" data-otp-box="" hidden><button type="button" class="lp-btn lp-btn-2" data-otp-send="">Send code</button><input name="_otp_code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="Code" aria-label="Verification code" data-otp-code="" data-ashniva-ignore="" hidden><button type="button" class="lp-btn lp-btn-2" data-otp-verify="" hidden>Verify</button><span class="lp-note" data-otp-msg="" role="status"></span></div>`
          : ""
      }</div>`;
    case "text":
      return `<div class="lp-field">${label}<textarea id="${esc(id)}" name="${esc(f.name)}" rows="3" maxlength="1000"${ph}${req}></textarea></div>`;
    case "select":
      return `<div class="lp-field">${label}<select id="${esc(id)}" name="${esc(f.name)}"${req}><option value="">${esc(f.placeholder || "Choose…")}</option>${f.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select></div>`;
    case "consent":
      return `<div class="lp-field lp-check"><input id="${esc(id)}" name="${esc(f.name)}" type="checkbox" value="yes"${req}><label for="${esc(id)}">${esc(f.label)}</label></div>`;
    case "hidden":
      return `<input type="hidden" name="${esc(f.name)}" data-param="${esc(f.param ?? "")}" value="">`;
  }
}

function formHtml(b: LandingFormBlock, input: RenderInput): string {
  const d = b.data;
  const otp = d.otp.enabled;
  const fields = d.fields.map((f) => fieldHtml(b.id, f, otp)).join("");
  const redirect = safeHref(d.redirect);
  return `<section class="lp-block lp-form" id="${esc(b.id)}" data-block="${esc(b.id)}"><div class="lp-wrap lp-narrow">${heading(b, d.heading)}
<form data-lp-form="${esc(b.id)}" data-page="${esc(input.pageId)}" data-ashniva-partial=""${otp ? ' data-otp="1"' : ""}${redirect ? ` data-redirect="${esc(redirect)}"` : ""} data-success="${esc(d.successMessage)}" method="post" action="#">
${fields}
<div class="lp-hp" aria-hidden="true"><label>Leave this empty<input name="website" type="text" tabindex="-1" autocomplete="off" data-ashniva-ignore=""></label></div>
<input type="hidden" name="_ts" value="${esc(input.ts)}">
<button type="submit" class="lp-btn lp-submit" data-part="button">${esc(d.submitLabel)}</button>
<p class="lp-note lp-error" data-lp-error="" role="alert"></p>
</form><p class="lp-success" data-lp-success="" hidden></p></div></section>`;
}

export function blockHtml(b: LandingBlock, input: RenderInput, first: boolean): string {
  const open = (cls: string) => `<section class="lp-block ${cls}" id="${esc(b.id)}" data-block="${esc(b.id)}"><div class="lp-wrap">`;
  const close = "</div></section>";
  switch (b.type) {
    case "hero": {
      const img = safeImg(b.data.image);
      return `${open(`lp-hero lp-${b.data.align}`)}${heading(b, b.data.heading, first ? "h1" : "h2")}${b.data.subheading ? `<p class="lp-lead">${esc(b.data.subheading)}</p>` : ""}${button(b.data.ctaLabel, b.data.ctaHref)}${
        img ? `<img class="lp-hero-img" src="${esc(img)}" alt="" loading="eager" decoding="async">` : ""
      }${close}`;
    }
    case "text":
      return `${open("lp-text")}${heading(b, b.data.heading)}${paragraphs(b.data.body)}${close}`;
    case "image": {
      const src = safeImg(b.data.src);
      return src ? `${open("lp-image")}<figure><img src="${esc(src)}" alt="${esc(b.data.alt)}" loading="lazy" decoding="async">${b.data.caption ? `<figcaption>${esc(b.data.caption)}</figcaption>` : ""}</figure>${close}` : "";
    }
    case "features":
      return `${open("lp-features")}${heading(b, b.data.heading)}<div class="lp-grid">${b.data.items.map((i) => `<div class="lp-card"><h3>${esc(i.title)}</h3>${i.body ? `<p>${esc(i.body)}</p>` : ""}</div>`).join("")}</div>${close}`;
    case "testimonials":
      return `${open("lp-testimonials")}${heading(b, b.data.heading)}<div class="lp-grid">${b.data.items
        .map((i) => `<figure class="lp-card"><blockquote>${esc(i.quote)}</blockquote><figcaption><strong>${esc(i.name)}</strong>${i.role ? ` · ${esc(i.role)}` : ""}</figcaption></figure>`)
        .join("")}</div>${close}`;
    case "faq":
      return `${open("lp-faq")}${heading(b, b.data.heading)}${b.data.items.map((i) => `<details><summary>${esc(i.q)}</summary>${paragraphs(i.a)}</details>`).join("")}${close}`;
    case "form":
      return formHtml(b, input);
    case "cta":
      return `${open("lp-cta")}${heading(b, b.data.heading)}${b.data.body ? `<p>${esc(b.data.body)}</p>` : ""}${button(b.data.label, b.data.href)}${close}`;
    case "whatsapp":
      return `${open("lp-contact")}${button(b.data.label, waLink(b.data.number, b.data.message), "lp-btn lp-wa")}${close}`;
    case "call":
      return `${open("lp-contact")}${button(b.data.label, `tel:+${b.data.number}`, "lp-btn lp-call")}${close}`;
  }
}

const RADIUS = { none: "0", small: "8px", large: "18px" } as const;

function css(content: LandingContent) {
  const t = content.theme;
  const font = LANDING_FONTS[t.font];
  // Colours were checked to be #rrggbb and the font comes from a fixed list, so they are safe inside CSS.
  return `:root{--p:${t.primary};--bg:${t.background};--fg:${t.text};--r:${RADIUS[t.radius]};--f:${font.stack}}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 var(--f);-webkit-font-smoothing:antialiased}
img{max-width:100%;height:auto;display:block}a{color:var(--p)}
.lp-block{padding:56px 20px}.lp-block+.lp-block{padding-top:24px}.lp-wrap{max-width:1040px;margin:0 auto}.lp-narrow{max-width:560px}
h1,h2,h3{line-height:1.2;margin:0 0 .6em}h1{font-size:clamp(2rem,5vw,3.2rem);letter-spacing:-.02em}h2{font-size:clamp(1.5rem,3.4vw,2.1rem);letter-spacing:-.01em}h3{font-size:1.1rem}
.lp-hero{padding-top:72px}.lp-center{text-align:center}.lp-center .lp-lead{margin-left:auto;margin-right:auto}.lp-lead{font-size:1.2rem;opacity:.85;max-width:640px;margin:0 0 1.4em}
.lp-hero-img{margin:40px auto 0;border-radius:var(--r)}
.lp-btn{display:inline-block;background:var(--p);color:#fff;text-decoration:none;font-weight:600;padding:14px 26px;border-radius:var(--r);border:0;font:600 1rem/1.2 var(--f);cursor:pointer}
.lp-btn:hover{filter:brightness(1.08)}.lp-btn-2{background:transparent;color:var(--p);border:1.5px solid var(--p);padding:9px 14px;font-size:.9rem}
.lp-wa{background:#1fa855}.lp-call{background:var(--fg);color:var(--bg)}.lp-contact{text-align:center}
.lp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}
.lp-card{margin:0;padding:22px;border:1px solid color-mix(in srgb,var(--fg) 14%,transparent);border-radius:var(--r)}.lp-card p{margin:0;opacity:.85}
blockquote{margin:0 0 12px;font-size:1.05rem}figcaption{font-size:.9rem;opacity:.75;margin-top:8px}
details{border-bottom:1px solid color-mix(in srgb,var(--fg) 14%,transparent);padding:14px 0}summary{cursor:pointer;font-weight:600}
.lp-form form{display:grid;gap:14px}.lp-field{display:grid;gap:6px}.lp-field label{font-weight:600;font-size:.95rem}
input,select,textarea{font:inherit;color:inherit;background:var(--bg);width:100%;padding:12px 14px;border:1.5px solid color-mix(in srgb,var(--fg) 25%,transparent);border-radius:var(--r)}
input:focus,select:focus,textarea:focus{outline:2px solid var(--p);outline-offset:1px}
.lp-check{grid-template-columns:auto 1fr;align-items:start}.lp-check input{width:20px;height:20px;margin-top:3px}.lp-check label{font-weight:400}
.lp-otp{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px}.lp-otp input{width:9em}
.lp-req{color:var(--p)}.lp-note{font-size:.9rem;margin:0;min-height:1em}.lp-error{color:#c62828}.lp-success{font-size:1.1rem;font-weight:600;padding:18px;border-radius:var(--r);background:color-mix(in srgb,var(--p) 12%,transparent)}
.lp-submit{width:100%;padding:16px}.lp-submit[disabled]{opacity:.6;cursor:wait}
.lp-hp{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}
@media (max-width:600px){.lp-block{padding:40px 16px}.lp-hero{padding-top:48px}}`;
}

/** The page's own script: fills tracking fields, checks phone codes, sends the form. ES5, no backticks. */
export const LANDING_FORM_JS = String.raw`(function(){
var d=document,w=window,TP=__TP__;
function q(n){try{return new URLSearchParams(location.search).get(n)}catch(e){return null}}
function first(){var o={};try{var ss=JSON.parse(localStorage.getItem("_ash_s")||"null");if(ss&&ss.q)o=ss.q}catch(e){}return o}
function tracking(){var o={},f=first();for(var i=0;i<TP.length;i++){var v=q(TP[i])||f[TP[i]];if(v)o[TP[i]]=String(v).slice(0,300)}return o}
function vid(){try{return localStorage.getItem("_ash_v")}catch(e){return null}}
function post(url,body){return fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),credentials:"same-origin"}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){j.__s=r.status;return j})})}
function msg(j){return j&&j.error&&j.error.message||"Something went wrong. Please try again."}
var forms=d.querySelectorAll("form[data-lp-form]");
for(var i=0;i<forms.length;i++)setup(forms[i]);
function setup(f){
 var hid=f.querySelectorAll("input[data-param]");for(var h=0;h<hid.length;h++){var v=q(hid[h].getAttribute("data-param"));if(v)hid[h].value=v.slice(0,300)}
 var err=f.querySelector("[data-lp-error]"),otp=f.getAttribute("data-otp")==="1",token=null,otpId=null,ph=f.querySelector("[data-otp-phone]");
 if(otp&&ph){
  var box=f.querySelector("[data-otp-box]"),send=f.querySelector("[data-otp-send]"),code=f.querySelector("[data-otp-code]"),ver=f.querySelector("[data-otp-verify]"),om=f.querySelector("[data-otp-msg]");
  box.hidden=false;
  ph.addEventListener("input",function(){token=null;otpId=null;om.textContent=""});
  send.addEventListener("click",function(){
   if(!ph.value){ph.focus();return}send.disabled=true;om.textContent="Sending…";
   post("/api/public/pages/otp/send",{pageId:f.getAttribute("data-page"),formId:f.getAttribute("data-lp-form"),phone:ph.value}).then(function(j){
    send.disabled=false;if(j.__s>=300){om.textContent=msg(j);return}
    otpId=j.otpId;code.hidden=false;ver.hidden=false;send.textContent="Send again";om.textContent=j.message||"We sent you a code.";code.focus()
   }).catch(function(){send.disabled=false;om.textContent="Could not send the code. Try again."})});
  ver.addEventListener("click",function(){
   if(!otpId||!code.value)return;ver.disabled=true;
   post("/api/public/pages/otp/verify",{otpId:otpId,code:code.value}).then(function(j){
    ver.disabled=false;if(j.__s>=300){om.textContent=msg(j);return}
    token=j.token;om.textContent="Number verified.";code.hidden=true;ver.hidden=true;send.hidden=true
   }).catch(function(){ver.disabled=false;om.textContent="Could not check the code. Try again."})});
 }
 f.addEventListener("submit",function(e){
  e.preventDefault();err.textContent="";
  if(otp&&!token){err.textContent="Please verify your phone number first.";return}
  var vals={},els=f.elements;
  for(var k=0;k<els.length;k++){var el=els[k];if(!el.name||el.name==="website"||el.name==="_ts"||el.name==="_otp_code"||el.type==="submit"||el.type==="button")continue;vals[el.name]=el.type==="checkbox"?!!el.checked:String(el.value||"")}
  var btn=f.querySelector("button[type=submit]");btn.disabled=true;
  post("/api/public/pages/submit",{pageId:f.getAttribute("data-page"),formId:f.getAttribute("data-lp-form"),values:vals,tracking:tracking(),website:f.elements.website?f.elements.website.value:"",ts:f.elements._ts.value,otpToken:token,visitorId:vid()}).then(function(j){
   btn.disabled=false;
   if(j.__s>=300){var t=msg(j);if(j.error&&j.error.details){var ks=[];for(var x in j.error.details)ks.push(j.error.details[x][0]);if(ks.length)t=ks.join(" ")}err.textContent=t;return}
   var to=f.getAttribute("data-redirect");if(to){location.href=to;return}
   var ok=f.parentNode.querySelector("[data-lp-success]");ok.textContent=f.getAttribute("data-success");ok.hidden=false;f.hidden=true;
  }).catch(function(){btn.disabled=false;err.textContent="Could not send. Check your connection and try again."});
 });
}
})();`;

export function formScript() {
  return LANDING_FORM_JS.replace("__TP__", () => scriptJson(LANDING_TRACKING_PARAMS));
}

const absolute = (url: string, base: string) => (url.startsWith("/") ? `${base.replace(/\/$/, "")}${url}` : url);

/** The whole page. */
export function renderLandingPage(input: RenderInput): string {
  const { content } = input;
  const seo = content.seo;
  const title = seo.title || input.title;
  const font = LANDING_FONTS[content.theme.font];
  const hero = content.blocks.find((b): b is Extract<LandingBlock, { type: "hero" }> => b.type === "hero");
  const og = safeImg(seo.ogImage) || safeImg(hero?.data.image ?? "");
  const n = ` nonce="${esc(input.nonce)}"`;
  const head: string[] = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${esc(title)}</title>`,
    seo.description ? `<meta name="description" content="${esc(seo.description)}">` : "",
    `<link rel="canonical" href="${esc(input.canonicalUrl)}">`,
    seo.noindex || input.preview ? '<meta name="robots" content="noindex,nofollow">' : "",
    `<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:url" content="${esc(input.canonicalUrl)}">`,
    seo.description ? `<meta property="og:description" content="${esc(seo.description)}">` : "",
    og ? `<meta property="og:image" content="${esc(absolute(og, input.baseUrl))}"><meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">',
  ];
  if (!input.preview) {
    // ── Google Consent Mode v2: defaults first, before any Google tag (Google requires this order) ──
    const defaults = input.property ? consentDefaultsSnippet(input.property.consentMode) : null;
    if (defaults) head.push(`<script${n}>${defaults}</script>`);
    const tag = content.settings.googleTagId;
    if (tag) {
      head.push(`<script async src="https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tag)}"${n}></script>`);
      head.push(`<script${n}>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${scriptJson(tag)});</script>`);
    }
    const gtm = content.settings.gtmId;
    if (gtm) {
      head.push(
        `<script${n}>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+(l!='dataLayer'?'&l='+l:'');var nn=d.querySelector('[nonce]');if(nn)j.setAttribute('nonce',nn.nonce||nn.getAttribute('nonce'));f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer',${scriptJson(gtm)});</script>`,
      );
    }
  }
  if (font.google) head.push(`<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${font.google}&display=swap">`);
  head.push(`<style${n}>${css(content)}</style>`);

  const body = content.blocks.map((b, i) => blockHtml(b, input, i === 0)).join("\n");
  const scripts: string[] = [];
  if (!input.preview) {
    if (content.blocks.some((b) => b.type === "form")) scripts.push(`<script${n}>${formScript()}</script>`);
    if (input.property) {
      const p = input.property;
      const attrs = [
        `data-key="${esc(p.publicKey)}"`,
        content.settings.consentBanner ? "data-require-consent data-banner" : "",
        p.consentMode !== "off" ? "data-consent-mode" : "",
      ]
        .filter(Boolean)
        .join(" ");
      scripts.push(`<script async src="/api/a.js?k=${encodeURIComponent(p.publicKey)}" ${attrs}${n}></script>`);
    }
  }
  return `<!doctype html>\n<html lang="en"><head>${head.filter(Boolean).join("\n")}</head>\n<body${input.preview ? ' class="lp-preview"' : ""}><main>\n${body}\n</main>\n${scripts.join("\n")}</body></html>`;
}

/** Content-Security-Policy for a served page: only our nonce'd scripts (and what they load), no plugins, no base tag. */
export function landingCsp(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'nonce-${nonce}' 'strict-dynamic' https: 'unsafe-inline'`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' https: data:",
    "connect-src 'self' https:",
    "frame-src https://www.googletagmanager.com",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
}
