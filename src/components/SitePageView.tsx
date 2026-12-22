"use client";

import { useEffect } from "react";
import { SITE_PAGES } from "@/site/pages.generated";
import type { SitePageName } from "@/site/types";
import { installBridge, loadWhatsappNumber } from "@/site/bridge";
import { loadOffer, renderPlans, wirePlanButtons } from "@/site/plans";

/**
 * Misho, 21 Dec: the designer's site, shown as it was designed. Its markup is
 * rendered here; its styles go into <head> and its scripts run once the
 * markup is on the page, with the bridge answering their calls to the server.
 * A page is one full load (the design links with plain anchors), so all of
 * this happens once per load.
 */
const RETURN_TEXT: Record<string, Record<string, string>> = {
  ka: {
    checkout: "გამოწერა მიღებულია. მადლობა!",
    topup: "ტოკენები დაემატა. მადლობა!",
    cancelled: "გადახდა გაუქმდა.",
  },
  en: {
    checkout: "Your subscription is active. Thank you!",
    topup: "Tokens added. Thank you!",
    cancelled: "Payment cancelled.",
  },
};

function showToast(msg: string): void {
  const t = document.createElement("div");
  t.className = "toast";
  t.setAttribute("role", "status");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

/** Stripe sends people back with ?checkout= or ?topup=; say how it went, once. */
function paymentReturn(lang: string): void {
  const q = new URLSearchParams(window.location.search);
  const text = RETURN_TEXT[lang] ?? RETURN_TEXT.en;
  const msg =
    q.get("checkout") === "success" ? text.checkout
      : q.get("topup") === "success" ? text.topup
        : q.get("topup") === "cancelled" || q.get("checkout") === "cancelled" ? text.cancelled
          : "";
  if (!msg) return;
  showToast(msg);
  ["checkout", "topup"].forEach((k) => q.delete(k));
  const rest = q.toString();
  window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
}

export default function SitePageView({ name }: { readonly name: SitePageName }) {
  const page = SITE_PAGES[name];

  useEffect(() => {
    // Once per page load: React may mount this twice (a remount after
    // hydration), and the design's scripts bind document-wide listeners that
    // must not be bound twice. Nothing is taken out again either: leaving the
    // page is a full load, since the design links with plain anchors.
    if (document.documentElement.dataset.netaiSite === name) return;
    document.documentElement.dataset.netaiSite = name;
    document.title = page.title;
    document.documentElement.lang = page.lang;

    const tpl = document.createElement("template");
    tpl.innerHTML = page.head;
    Array.from(tpl.content.children).forEach((el) => document.head.appendChild(el));
    installBridge(page.lang);

    (async () => {
      // The design's WhatsApp links read the number when their script runs.
      await loadWhatsappNumber();
      if (document.getElementById("plansLive")) {
        renderPlans(document, await loadOffer(), page.lang);
        wirePlanButtons(document, page.lang, showToast);
      }
      for (const code of page.scripts) {
        const s = document.createElement("script");
        s.textContent = code;
        document.body.appendChild(s);
      }
      paymentReturn(page.lang);
    })();
  }, [name, page]);

  return <div className="netai-site" dangerouslySetInnerHTML={{ __html: page.body }} />;
}
