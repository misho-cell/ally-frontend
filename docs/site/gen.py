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
    # A number the server does not know: sign-up asks for the name.
    js = js.replace("""if(!res.ok||data.ok!==true)throw Error(""",
                    """if(res.status===404){location.assign((ka?'/login':'/login?lang=en')+'#signup');throw Error('server')}
   if(!res.ok||data.ok!==true)throw Error(""")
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
