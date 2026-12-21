"use client";

import { readSessionToken } from "@/lib/session";
import { startStripeCheckout, startStripeTopup } from "@/lib/stripe";

/**
 * The price cards of the home page. The design drew four cards with numbers of
 * its own; the numbers are the server's (GET /billing/offer: the monthly plan
 * and the token packs), so the cards are drawn from it, in the design's markup.
 */
const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

interface Pack {
  readonly id: number;
  readonly tokens: number;
  readonly price: number;
}

export interface Offer {
  readonly pro: number | null;
  readonly inviteDays: number | null;
  readonly packs: readonly Pack[];
}

const TEXT = {
  ka: {
    free: "საწყისი",
    freeNote: "ბარათი არ გჭირდება.",
    freeAct: "უფასო",
    pack: (i: number, n: number) => (i === 0 ? "მცირე პაკეტი" : i === n - 1 ? "დიდი პაკეტი" : "საშუალო პაკეტი"),
    tokens: (n: string) => `${n} ტოკენი`,
    once: "ერთჯერადი შევსება.",
    buy: "შეძენა",
    pro: "Pro",
    month: " თვეში",
    proNote: "ყოველთვიური გამოწერა",
    proDs: "ყოველდღიური გამოყენებისთვის.",
    subscribe: "გამოწერა",
    invite: (n: number) => `მოწვევით შემოხვედი? პირველი ${n} დღე უფასოა.`,
    failed: "ფასები ვერ ჩაიტვირთა. განაახლე გვერდი.",
    gone: "ეს პაკეტი აღარ იყიდება. განაახლე გვერდი.",
  },
  en: {
    free: "Starter",
    freeNote: "No card needed.",
    freeAct: "Free",
    pack: (i: number, n: number) => (i === 0 ? "Small pack" : i === n - 1 ? "Large pack" : "Medium pack"),
    tokens: (n: string) => `${n} tokens`,
    once: "One-time top-up.",
    buy: "Buy",
    pro: "Pro",
    month: " a month",
    proNote: "Monthly subscription",
    proDs: "For everyday use.",
    subscribe: "Subscribe",
    invite: (n: number) => `Joined with an invitation? Your first ${n} days are free.`,
    failed: "Prices could not be loaded. Reload the page.",
    gone: "This pack is no longer on sale. Reload the page.",
  },
} as const;

const usd = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

export async function loadOffer(): Promise<Offer | null> {
  try {
    const res = await fetch(`${API}/billing/offer`);
    if (!res.ok) return null;
    const raw = (await res.json()) as { data?: Record<string, unknown> };
    const d = raw.data ?? {};
    const plans = (d.plans ?? {}) as Record<string, unknown>;
    const packs = Array.isArray(d.token_packs) ? d.token_packs : [];
    return {
      pro: num(plans.pro),
      inviteDays: num(d.invite_free_days),
      packs: packs.flatMap((p) => {
        const r = p as Record<string, unknown>;
        const id = num(r.id);
        const tokens = num(r.tokens);
        const price = num(r.price_usd);
        return id && tokens && price ? [{ id, tokens, price }] : [];
      }),
    };
  } catch {
    return null;
  }
}

function card(plan: string, name: string, price: string, tokens: string, note: string, act: string, hot = false): string {
  return `<div class="plan${hot ? " hot" : ""}" data-plan="${plan}"><div class="nm">${name}</div><div class="pr">${price}</div><div class="tk">${tokens}</div><div class="ds">${note}</div>${act}</div>`;
}

/** Fills the cards; a failed read says so rather than showing an empty row. */
export function renderPlans(root: Document, offer: Offer | null, lang: string): void {
  const t = lang === "ka" ? TEXT.ka : TEXT.en;
  const box = root.getElementById("plansLive");
  if (!box) return;
  if (!offer) {
    box.innerHTML = `<p class="lead" role="status">${t.failed}</p>`;
    return;
  }
  const lead = root.getElementById("pricingLead");
  if (lead && offer.inviteDays) {
    lead.textContent = t.invite(offer.inviteDays);
    lead.hidden = false;
  }
  const cards = [card("free", t.free, "$0", "", t.freeNote, `<span class="act off">${t.freeAct}</span>`)];
  offer.packs.forEach((p, i) => {
    cards.push(card(`pack-${p.id}`, t.pack(i, offer.packs.length), usd(p.price), t.tokens(thousands(p.tokens)), t.once,
      `<a class="act" href="#pricing" data-buy="pack" data-pack="${p.id}">${t.buy}</a>`));
  });
  if (offer.pro) {
    cards.push(card("pro", t.pro, `${usd(offer.pro)}<small>${t.month}</small>`, t.proNote, t.proDs,
      `<a class="act" href="#pricing" data-buy="pro">${t.subscribe}</a>`, true));
  }
  box.innerHTML = cards.join("");
}

/** A buy button: signed out it goes to sign-up first; signed in, to Stripe. */
export function wirePlanButtons(root: Document, lang: string, toast: (msg: string) => void): () => void {
  const t = lang === "ka" ? TEXT.ka : TEXT.en;
  const onClick = async (e: Event) => {
    const el = (e.target as Element | null)?.closest<HTMLElement>("[data-buy]");
    if (!el) return;
    e.preventDefault();
    if (!readSessionToken()) {
      window.location.href = (lang === "ka" ? "/login" : "/login?lang=en") + "#signup";
      return;
    }
    if (el.dataset.busy === "1") return;
    el.dataset.busy = "1";
    const out = el.dataset.buy === "pro" ? await startStripeCheckout() : await startStripeTopup(Number(el.dataset.pack));
    el.dataset.busy = "";
    if (out.kind === "gone") toast(t.gone);
    else if (out.kind === "unavailable" || out.kind === "failed") toast(out.message);
  };
  root.addEventListener("click", onClick);
  return () => root.removeEventListener("click", onClick);
}
