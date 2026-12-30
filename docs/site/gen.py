"""Turns the designer's single-file site (netai-site2.html) into the frontend's
site pages: images to public/site/, markup, styles and scripts to
src/site/pages.generated.ts. Run: python3 -I gen.py <design.html> <frontend-root>.
"""
import hashlib
import json
import os
import re
import sys

SRC, ROOT = sys.argv[1], sys.argv[2]
PUB = os.path.join(ROOT, 'public', 'site')
os.makedirs(PUB, exist_ok=True)
EXT = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
       'image/svg+xml': 'svg', 'image/avif': 'avif', 'video/mp4': 'mp4', 'video/webm': 'webm'}
import base64
import urllib.parse


def unpack_data(text):
    def repl(m):
        mime, enc, payload = m.group(1), m.group(2), m.group(3)
        if mime not in EXT:
            return m.group(0)
        raw = base64.b64decode(payload) if enc == ';base64' else urllib.parse.unquote(payload).encode()
        name = hashlib.sha1(raw).hexdigest()[:16] + '.' + EXT[mime]
        path = os.path.join(PUB, name)
        if not os.path.exists(path):
            open(path, 'wb').write(raw)
        return '/site/' + name
    # Only base64 payloads become files; a URL-encoded inline SVG (an icon in
    # the CSS) stays where it is, spaces and all.
    text = re.sub(r'data:([a-z]+/[a-z0-9.+-]+)(;base64),([A-Za-z0-9+/=]+)', repl, text)
    return text


LINKS = [
    ('"?p=home-en"', '"/?lang=en"'), ('"?p=home"', '"/"'),
    ('"?p=auth-en#login"', '"/login?lang=en#login"'), ('"?p=auth-en#signup"', '"/login?lang=en#signup"'),
    ('"?p=auth-en"', '"/login?lang=en"'), ('"?p=auth#login"', '"/login#login"'),
    ('"?p=auth#signup"', '"/login#signup"'), ('"?p=auth"', '"/login"'),
    ('"plans.html"', '"/#pricing"'), ('"terms.html"', '"/terms"'), ('"privacy.html"', '"/privacy"'),
    ('"refund.html"', '"/refund"'),
]


def fix_links(t):
    for a, b in LINKS:
        t = t.replace('href=' + a, 'href=' + b)
    return t



# Misho, 22 Dec: the WhatsApp window confirms the number and opens Netai's chat
# with what the person typed. A number the server does not know is asked for
# its name in the same window (the typed text would be lost on the sign-up page),
# and a member signing in here has chosen WhatsApp (via:'wa', see bridge.ts).
WA_NAME_INPUT = """
 <input id="waName" hidden aria-label="${t('სახელი და გვარი','First and last name')}" placeholder="${t('სახელი და გვარი','First and last name')}" autocomplete="name">"""
WA_GATE_FUNCS = """ const nameIn=q('#waName');
 function askName(){step=2;clearInterval(clock);otp.hidden=true;q('#waLinks').hidden=true;nameIn.hidden=false;q('#waTitle').textContent=t('რეგისტრაცია','Sign up');q('#waNote').textContent=t('ეს ნომერი ჯერ არ არის რეგისტრირებული. შეიყვანე სახელი და გვარი.','This number is not registered yet. Enter your first and last name.');go.textContent=t('გაგრძელება','Continue');setTimeout(()=>nameIn.focus(),0)}
 function openChat(data){const dest=String(data.whatsappNumber||window.netaiSettings.whatsapp||'').replace(/^\\+/,'');if(!/^[1-9]\\d{7,14}$/.test(dest)){q('#waTitle').textContent=t('ნომერი დადასტურებულია','Number verified');q('#waNote').textContent=t('Netai-ის WhatsApp ნომერი ჯერ არ არის დაკავშირებული.','Netai’s WhatsApp number is not connected yet.');form.hidden=true;return}location.assign('https://wa.me/'+dest+'?text='+encodeURIComponent(draft));modal.close()}
 async function named(){
   if(pending||!modal.open)return;
   error.textContent='';
   const name=nameIn.value.trim().split(/\\s+/).filter(Boolean).join(' ');
   if(name.split(' ').length<2){error.textContent=t('შეიყვანე სახელი და გვარი.','Enter your first and last name.');nameIn.focus();return}
   const id=++run;busy(true);nameIn.disabled=true;
   try{const data=await request('name',{phone:number,name});if(id!==run||!modal.open)return;openChat(data)}
   catch(e){if(id!==run)return;error.textContent=e.detail||(e.message==='limit'?t('ცოტა ხანში სცადე თავიდან.','Please try again later.'):t('სერვერთან დაკავშირება ვერ მოხერხდა. სცადე თავიდან.','Unable to complete the request. Try again.'))}
   finally{if(id===run){busy(false);nameIn.disabled=false}}
 }
"""


# Lika's task, 30 Dec (through Misho): before the chat opens, a person who has
# made no choice yet is asked once whether Netai may be their assistant in
# WhatsApp. Either answer is saved first (PUT /profile/whatsapp/choice through
# the bridge), then the chat opens. A person who already chose is not asked.
WA_CONSENT_HTML = """<p role="alert" id="waError"></p>
 <div id="waConsent" hidden><button type="button" class="btn-wa" id="waAgree" style="white-space:normal;height:auto;min-height:54px;padding:12px 16px;line-height:1.35">${t('ვეთანხმები და გადავდივარ WhatsApp-ში','I agree, open WhatsApp')}</button>
 <button type="button" id="waLater">${t('მოგვიანებით','Later')}</button>
 <small style="display:block;margin-top:12px;font-size:.8rem;color:#a7c0bb">${t('თანხმობის გაუქმება შეიძლება პროფილიდან ან ჩატში სიტყვით „გაჩერება“.','You can withdraw consent from your profile or by writing “stop” in the chat.')}</small></div>"""
WA_CONSENT_FUNCS = """ const consentBox=q('#waConsent');
 function askConsent(data){step=3;clearInterval(clock);otp.hidden=true;nameIn.hidden=true;q('#waLinks').hidden=true;q('#waNumber').hidden=true;go.hidden=true;error.textContent='';q('#waTitle').textContent=t('ნომერი დადასტურებულია','Number verified');q('#waNote').textContent=t('თანახმა ვარ, Netai იყოს ჩემი პირადი ასისტენტი WhatsApp-ში და აქ გამომიგზავნოს ჩემი დავალებების შედეგები და შეხსენებები.','I agree that Netai may be my personal assistant in WhatsApp and send me my task results and reminders there.');consentBox.hidden=false;q('#waAgree').onclick=()=>choose('granted',data);q('#waLater').onclick=()=>choose('postponed',data);q('#waAgree').focus()}
 async function choose(choice,data){if(pending)return;busy(true);q('#waAgree').disabled=true;q('#waLater').disabled=true;try{await fetch('/api/whatsapp/choice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({choice})})}catch(e){}finally{busy(false);q('#waAgree').disabled=false;q('#waLater').disabled=false}if(modal.open)openChat(data)}
"""


def wa_gate(js):
    if "modal.id='waGate'" not in js:
        return js
    swaps = [
        (r'(<input id="waOtp"[^>]*>)', None),
        ("""if(!res.ok||data.ok!==true)throw Error(""",
         """if(res.status===404&&action==='verify')throw Error('name');
   if(res.status===403&&action==='name'){const x=Error('refused');x.detail=data.message;throw x}
   if(!res.ok||data.ok!==true)throw Error("""),
        ("{phone:number,code:otp.value}", "{phone:number,code:otp.value,via:'wa'}"),
        ("q('#waNumber').hidden=!!step;", "q('#waNumber').hidden=!!step;q('#waName').hidden=true;q('#waConsent').hidden=true;go.hidden=false;"),
        ('<p role="alert" id="waError"></p>', WA_CONSENT_HTML),
        ("""     clearInterval(clock);otp.value='';
     const dest=""", """     clearInterval(clock);otp.value='';
     if(data.askConsent){askConsent(data);return}
     const dest="""),
        ("""}catch(e){
     if(id!==run)return;
     error.textContent=e.message==='code'""", """}catch(e){
     if(id!==run)return;
     if(e.message==='name'){askName();return}
     error.textContent=e.message==='code'"""),
        ("form.onsubmit=e=>{e.preventDefault();submit(!!step)};",
         WA_GATE_FUNCS.replace("if(id!==run||!modal.open)return;openChat(data)}",
                               "if(id!==run||!modal.open)return;if(data.askConsent)askConsent(data);else openChat(data)}")
         + WA_CONSENT_FUNCS
         + " form.onsubmit=e=>{e.preventDefault();if(step===3)return;if(step===2)named();else submit(!!step)};"),
    ]
    for old, new in swaps:
        if new is None:
            js, n = re.subn(old, lambda m: m.group(1) + WA_NAME_INPUT, js, count=1)
        else:
            n = js.count(old)
            js = js.replace(old, new)
        if n != 1:
            raise SystemExit('wa_gate: expected one match for ' + old[:50])
    return js


# Lika's task, 30 Dec: consent can be taken back from the profile. The account
# menu shows whether Netai's WhatsApp messages are on, with a switch beside it
# (PUT /profile/whatsapp through the bridge; „გაჩერება" in the chat does the same).
ACCOUNT_WA_ROW = {
    'ka': ('WhatsApp', 'WhatsApp-ის შეტყობინებები'),
    'en': ('WhatsApp', 'WhatsApp messages'),
}
ACCOUNT_WA_ICON = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
                   'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
                   '<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5z"/></svg>')


def account_wa_row(body, lang):
    title, label = ACCOUNT_WA_ROW.get(lang, ACCOUNT_WA_ROW['en'])
    row = ('<div class="am-cx" id="acWaRow">\n            <span class="am-cx-ic">' + ACCOUNT_WA_ICON +
           '</span>\n            <div><b>' + title + '</b><span id="acWa" aria-label="' + label +
           '"></span></div>\n            <button type="button" class="am-copy" id="acWaBtn"></button>\n'
           '          </div>\n          ')
    anchor = '<section class="am-inv"'
    if body.count(anchor) != 1:
        return body
    return body.replace(anchor, row + anchor)


ACCOUNT_WA_CALL = ('    $("acCode").textContent = code;\n  }', '    $("acCode").textContent = code;\n    renderWa(u);\n  }')
ACCOUNT_WA_FUNCS = """
  const waKa = document.documentElement.lang === "ka";
  function renderWa(u) {
    const on = u.whatsapp === "granted";
    $("acWa").textContent = on ? (waKa ? "ჩართულია" : "On") : (waKa ? "გამორთულია" : "Off");
    $("acWaBtn").textContent = on ? (waKa ? "გამორთვა" : "Turn off") : (waKa ? "ჩართვა" : "Turn on");
    $("acWaBtn").hidden = DEMO;
  }
  $("acWaBtn").addEventListener("click", async e => {
    if (!user) return;
    const b = e.currentTarget, next = user.whatsapp !== "granted";
    b.disabled = true;
    try {
      const r = await fetch("/api/whatsapp/switch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: next }) });
      if (!r.ok) throw Error("switch");
      user = Object.assign({}, user, { whatsapp: next ? "granted" : "declined" });
      renderWa(user);
    } catch (err) { toast(waKa ? "ვერ შეიცვალა. სცადე თავიდან." : "Could not change it. Try again."); }
    finally { b.disabled = false; }
  });
"""


def account_wa(js):
    old, new = ACCOUNT_WA_CALL
    if js.count(old) != 1:
        return js
    js = js.replace(old, new)
    end = js.index(new) + len(new)
    return js[:end] + '\n' + ACCOUNT_WA_FUNCS + js[end:]


def fix_script(js):
    js = re.sub(r'window\.netaiSettings\s*=\s*\{[^}]*\};?',
                'window.netaiSettings = {demo:false, whatsapp:(window.__NETAI_WA__||"")};', js)
    js = js.replace('https://mcp.netai.guru/mcp', 'https://api.netai.guru/mcp')
    # The preview's stand-in number must never become a real link.
    js = js.replace('window.netaiSettings.whatsapp || "995500000000"', 'window.netaiSettings.whatsapp || ""')
    js = js.replace('"https://netai.guru/auth.html"', '"https://netai.guru/login"')
    js = re.sub(r'document\.addEventListener\(\s*["\']DOMContentLoaded["\']\s*,', '((f)=>f())(', js)
    js = js.replace('location.href = "?p=home-en"', 'location.href = "/?lang=en"')
    js = js.replace('location.href = "?p=home"', 'location.href = "/"')
    # The home page's account script: uploads go through the bridge, not a raw XHR.
    js = re.sub(r'return new Promise\(\(res, rej\) => \{\s*const x = new XMLHttpRequest\(\);.*?x\.send\(fd\);\s*\}\);',
                'return window.netaiBridge.upload(file, onProgress);', js, flags=re.S)
    js = wa_gate(js)
    js = account_wa(js)
    js = js.replace("""      stopTimer(); signIn(res.user);
    } catch (ex) {""", """      stopTimer(); signIn(res.user);
    } catch (ex) {
      if (ex.status === 404) { stopTimer(); show("stepForm"); setMode("signup"); $("formErr").textContent = ex.message; $("fullname").focus(); return; }
      if (ex.status === 403 || ex.status === 429) { $("codeErr").textContent = ex.message; return; }""")
    return js


def split_page(html, name):
    html = re.sub(r'<script[^>]*id="netai-pages".*?</script>', '', html, flags=re.S)
    html = unpack_data(html)
    head = html[html.find('<head'):html.find('</head>')]
    lang = re.search(r'<html[^>]*lang="([a-z]+)"', html).group(1)
    title = re.search(r'<title>(.*?)</title>', head, re.S).group(1).strip()
    styles = ''.join(re.findall(r'<style[^>]*>.*?</style>', head, re.S))
    fonts = ''.join(l for l in re.findall(r'<link[^>]*>', head) if 'fonts.googleapis.com/css' in l)
    body = html[html.find('>', html.find('<body')) + 1:html.rfind('</body>')]
    scripts = re.findall(r'<script[^>]*>(.*?)</script>', body, re.S)
    body = re.sub(r'<script[^>]*>.*?</script>', '', body, flags=re.S)
    # Loader of the preview's other pages: not needed, each page is its own route.
    scripts = [s for s in scripts if 'netai-pages' not in s]
    body_styles = ''.join(re.findall(r'<style[^>]*>.*?</style>', body, re.S))
    body = re.sub(r'<style[^>]*>.*?</style>', '', body, flags=re.S)
    body = fix_links(body)
    body = account_wa_row(body, lang)
    # Prices are the server's: the cards are drawn from GET /billing/offer.
    body = re.sub(r'(<div class="plans")>.*?</div>\s*</div>\s*</section>',
                  r'\1 id="plansLive"></div>\n    </div>\n  </section>', body, count=1, flags=re.S)
    body = re.sub(r'(<section class="sec" id="pricing">.*?<p class="lead")>[^<]*(</p>)',
                  r'\1 id="pricingLead" hidden>\2', body, count=1, flags=re.S)
    return {
        'lang': lang, 'title': title, 'head': fonts + styles + body_styles, 'body': body,
        'scripts': [fix_script(s) for s in scripts],
    }


src = open(SRC, encoding='utf-8').read()
others = json.loads(re.search(r'<script[^>]*id="netai-pages"[^>]*>(.*?)</script>', src, re.S).group(1))
pages = {'home': split_page(src, 'home'), 'homeEn': split_page(others['home-en'], 'homeEn'),
         'auth': split_page(others['auth'], 'auth'), 'authEn': split_page(others['auth-en'], 'authEn')}
out = os.path.join(ROOT, 'src', 'site', 'pages.generated.ts')
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, 'w', encoding='utf-8') as f:
    f.write('// Generated from the designer\'s netai-site2.html (Misho, 21 Dec) by\n')
    f.write('// docs/site/gen.py. Edit the design and regenerate; do not edit by hand.\n')
    f.write('import type { SitePage } from "./types";\n\n')
    f.write('export const SITE_PAGES: Record<"home" | "homeEn" | "auth" | "authEn", SitePage> = ')
    f.write(json.dumps(pages, ensure_ascii=False, indent=1))
    f.write(';\n')
for k, v in pages.items():
    print(k, v['lang'], len(v['head']), len(v['body']), [len(s) for s in v['scripts']])
print(sorted(os.listdir(PUB)))
