"use client";

import { authHeaders } from "@/lib/deviceId";
import { persistSessionToken, clearSessionToken, readSessionToken } from "@/lib/session";
import { clearUserScopedStorage } from "@/lib/user";
import { forgetLinkCode, rememberLinkCode, readLinkCode } from "@/lib/invite";
import { normalizeVcfPhones, withoutPhotos } from "@/lib/vcfPhones";

/**
 * Misho, 21 Dec: netai.guru is now the designer's site, and its scripts speak
 * to a backend of their own shape (POST /api/auth/send-code, /api/auth/verify,
 * GET /api/me, the contacts upload). This answers those calls from the real
 * server's routes, so the design's code runs unchanged and the rules that live
 * on the server (who may register, the invitation gates) stay where they are.
 */
const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const PENDING_KEY = "netai_site_pending";
const NAME_SPLIT = /\s+/;

interface Pending {
  readonly mode: "signup" | "login";
  readonly name: string;
  readonly ref: string | null;
}

export interface SiteUser {
  readonly name: string;
  readonly phone: string;
  readonly plan: string;
  readonly tokens: number;
  readonly tokensTotal: number;
  readonly referralCode: string;
  readonly contactsCount: number;
  /** Lika, 30 Dec: granted, declined, postponed or none (GET /profile/whatsapp). */
  readonly whatsapp: string;
}

interface ServerReply {
  readonly ok: boolean;
  readonly status: number;
  readonly data: Record<string, unknown>;
  readonly message: string;
  readonly reason: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function record(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

async function server(path: string, body?: unknown, signedIn = false): Promise<ServerReply> {
  const headers = signedIn ? authHeaders({ "Content-Type": "application/json" }) : { "Content-Type": "application/json" };
  const res = await fetch(`${API}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = record(await res.json().catch(() => ({})));
  const ok = res.ok && raw.success !== false;
  const data = record(raw.data ?? raw);
  const message = typeof raw.error === "string" ? raw.error : typeof raw.message === "string" ? raw.message : "";
  const reason = typeof raw.reason === "string" ? raw.reason : "";
  return { ok, status: res.status, data, message, reason };
}

function readPending(): Pending | null {
  try {
    const v = record(JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "null"));
    const mode = v.mode === "login" ? "login" : "signup";
    return { mode, name: typeof v.name === "string" ? v.name : "", ref: typeof v.ref === "string" ? v.ref : null };
  } catch {
    return null;
  }
}

function writePending(p: Pending): void {
  try { sessionStorage.setItem(PENDING_KEY, JSON.stringify(p)); } catch { /* the code step still works without it */ }
}

function refusal(reply: ServerReply, fallback: string): Response {
  const status = reply.status === 429 ? 429 : reply.status === 403 ? 403 : 400;
  return json({ ok: false, message: reply.message || fallback }, status);
}

async function sendCode(body: Record<string, unknown>): Promise<Response> {
  const phone = String(body.phone ?? "");
  const mode = body.mode === "login" ? "login" : "signup";
  const first = typeof body.firstName === "string" ? body.firstName : "";
  const last = typeof body.lastName === "string" ? body.lastName : "";
  const ref = (typeof body.ref === "string" && body.ref.trim()) || readLinkCode();
  const earlier = readPending();
  // A resend carries no name: keep the one typed with the first request.
  const name = [first, last].filter(Boolean).join(" ") || earlier?.name || "";
  writePending({ mode, name, ref });
  const reply = await server("/auth/request-otp", ref ? { phone, actionType: "AUTH", referralCode: ref } : { phone, actionType: "AUTH" });
  return reply.ok ? json({ ok: true }) : refusal(reply, "send_failed");
}

async function signedIn(token: string, user: Partial<SiteUser>): Promise<Response> {
  clearSessionToken();
  clearUserScopedStorage();
  persistSessionToken(token);
  forgetLinkCode();
  try { sessionStorage.removeItem(PENDING_KEY); } catch { /* nothing to forget */ }
  const [whatsappNumber, askConsent] = await Promise.all([loadWhatsappNumber(), siteShouldAsk()]);
  return json({ ok: true, user, whatsappNumber, askConsent });
}

/** A PUT to the server, signed in; the reply in the server's own shape. */
async function put(path: string, body: unknown): Promise<ServerReply> {
  const res = await fetch(`${API}${path}`, {
    method: "PUT",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
  const raw = record(await res.json().catch(() => ({})));
  const message = typeof raw.error === "string" ? raw.error : "";
  return { ok: res.ok && raw.success !== false, status: res.status, data: record(raw.data), message, reason: "" };
}

/**
 * Lika's task, 30 Dec: whether the site asks the WhatsApp question before the
 * chat opens. Only a person who has chosen nothing anywhere is asked; when the
 * server cannot say, the site does not ask and the chat asks instead.
 */
async function siteShouldAsk(): Promise<boolean> {
  try {
    const reply = await server("/profile/whatsapp", undefined, true);
    return reply.ok && reply.data.site_should_ask === true;
  } catch {
    return false;
  }
}

const SITE_CHOICES: ReadonlySet<string> = new Set(["granted", "postponed"]);

/** The site's answer to the question, saved before the chat opens. */
async function choose(body: Record<string, unknown>): Promise<Response> {
  const choice = String(body.choice ?? "");
  if (!SITE_CHOICES.has(choice) || !readSessionToken()) return json({ ok: false }, 400);
  const reply = await put("/profile/whatsapp/choice", { choice });
  return reply.ok ? json({ ok: true }) : json({ ok: false }, reply.status === 401 ? 401 : 502);
}

/** The account menu's switch: Netai's WhatsApp messages on or off. */
async function switchWhatsapp(body: Record<string, unknown>): Promise<Response> {
  if (typeof body.on !== "boolean" || !readSessionToken()) return json({ ok: false }, 400);
  const reply = await put("/profile/whatsapp", { opted_in: body.on });
  return reply.ok ? json({ ok: true }) : json({ ok: false }, reply.status === 401 ? 401 : 502);
}

async function register(phone: string, pending: Pending): Promise<Response> {
  const elig = await server("/auth/eligibility", pending.ref ? { phone, referralCode: pending.ref } : { phone });
  if (!elig.ok) return refusal(elig, "not_eligible");
  if (elig.data.eligible !== true) {
    const line = typeof elig.data.refusalLine === "string" ? elig.data.refusalLine : "";
    return json({ ok: false, message: line || elig.message || "invitation_required" }, 403);
  }
  const body: Record<string, unknown> = { phone, name: pending.name };
  if (pending.ref) body.referralCode = pending.ref;
  const reg = await server("/auth/register", body);
  const token = typeof reg.data.token === "string" ? reg.data.token : "";
  if (!reg.ok || !token) return refusal(reg, "register_failed");
  return signedIn(token, { name: pending.name, phone });
}

/** The WhatsApp window's last step for a new number: the name, then the account. */
async function nameAndRegister(body: Record<string, unknown>): Promise<Response> {
  const phone = String(body.phone ?? "");
  const name = String(body.name ?? "").trim().split(NAME_SPLIT).filter(Boolean).join(" ");
  if (!phone || name.split(" ").length < 2) return json({ ok: false, message: "name_required" }, 400);
  const pending = readPending() ?? { mode: "signup", name: "", ref: readLinkCode() };
  return register(phone, { ...pending, name });
}

async function verify(body: Record<string, unknown>, lang: string): Promise<Response> {
  const phone = String(body.phone ?? "");
  const pending = readPending() ?? { mode: "signup", name: "", ref: readLinkCode() };
  const otp = await server("/auth/verify-otp", { phone, code: String(body.code ?? ""), actionType: "AUTH" });
  if (!otp.ok) return refusal(otp, "invalid_code");
  const login = await server("/auth/complete-login", pending.ref ? { phone, referralCode: pending.ref } : { phone });
  if (!login.ok) return refusal(login, login.reason || "login_failed");
  const token = typeof login.data.token === "string" ? login.data.token : "";
  if (login.data.isNewUser !== true && token) return signedIn(token, { phone });
  if (pending.name.split(NAME_SPLIT).filter(Boolean).length >= 2) return register(phone, pending);
  // A number the server does not know, reached without a name (the login tab,
  // or WhatsApp's short form): the sign-up form asks for it.
  const ask = lang === "ka"
    ? "ეს ნომერი ჯერ არ არის რეგისტრირებული. შეიყვანე სახელი და გვარი."
    : "This number is not registered yet. Enter your first and last name.";
  return json({ ok: false, message: ask }, 404);
}

async function me(): Promise<Response> {
  if (!readSessionToken()) return json({ ok: false }, 401);
  const [profile, tokens, invite, onboarding, whatsapp] = await Promise.all([
    server("/profile", undefined, true),
    server("/billing/tokens", undefined, true),
    server("/profile/invite-link", undefined, true),
    server("/profile/onboarding", undefined, true),
    server("/profile/whatsapp", undefined, true),
  ]);
  if (profile.status === 401) {
    clearSessionToken();
    return json({ ok: false }, 401);
  }
  if (!profile.ok) return json({ ok: false }, 502);
  const p = profile.data;
  const live = ["trialing", "active", "past_due"].includes(String(p.subscription_status ?? ""));
  const balance = Number(tokens.data.balance ?? 0);
  const granted = Number(tokens.data.grantedThisPeriod ?? 0);
  const user: SiteUser = {
    name: String(p.name ?? "").trim(),
    phone: String(p.phone ?? ""),
    plan: live ? "pro" : "free",
    tokens: Number.isFinite(balance) ? balance : 0,
    tokensTotal: Number.isFinite(granted) && granted > 0 ? granted : balance,
    referralCode: typeof invite.data.code === "string" ? invite.data.code : "",
    contactsCount: Number(onboarding.data.contacts_count ?? 0) || 0,
    whatsapp: typeof whatsapp.data.status === "string" ? whatsapp.data.status : "none",
  };
  return json(user);
}

function logout(): Response {
  clearSessionToken();
  clearUserScopedStorage();
  return json({ ok: true });
}

const PHONE_HEADER = /phone|mobile|tel|ტელ|ნომ/i;
const NAME_HEADER = /^(name|full name|display name|first name|given name|last name|family name|სახელი|გვარი)/i;

/** Splits one CSV line, quotes respected. */
function csvCells(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted && ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) { cells.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

/** A contacts export as CSV (Google's, Outlook's): one contact per row with a name and its numbers. */
export function contactsFromCsv(text: string): { name: string; phones: string[] }[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const head = csvCells(lines[0]);
  const nameCols = head.flatMap((h, i) => (NAME_HEADER.test(h) ? [i] : []));
  const phoneCols = head.flatMap((h, i) => (PHONE_HEADER.test(h) && !/type|label/i.test(h) ? [i] : []));
  return lines.slice(1).flatMap((line) => {
    const cells = csvCells(line);
    const name = nameCols.map((i) => cells[i] ?? "").filter(Boolean).join(" ").trim();
    const phones = phoneCols.flatMap((i) => (cells[i] ?? "").split(":::")).map((v) => v.trim()).filter(Boolean);
    return name && phones.length ? [{ name, phones }] : [];
  });
}

async function upload(file: File, onProgress: (pct: number) => void): Promise<{ count: number }> {
  const text = await file.text();
  onProgress(35);
  const isCsv = /\.csv$/i.test(file.name);
  const reply = isCsv
    ? await server("/contacts/import", { contacts: contactsFromCsv(text) }, true)
    : await server("/contacts/import-vcf", { vcfContent: normalizeVcfPhones(withoutPhotos(text)) }, true);
  if (!reply.ok) throw new Error(reply.message || "upload_failed");
  onProgress(100);
  const imported = Number(reply.data.imported ?? 0);
  return { count: Number.isFinite(imported) ? imported : 0 };
}

let waNumber = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? "").replace(/\D/g, "");

/**
 * Netai's WhatsApp number, for the site's wa.me links. The server owns it
 * (GET /whatsapp/number reads it from Meta); a value set on the frontend host
 * still wins. "" when neither has one, which the design shows as not connected.
 */
export async function loadWhatsappNumber(): Promise<string> {
  if (!waNumber) {
    try {
      const reply = await server("/whatsapp/number");
      const n = typeof reply.data.number === "string" ? reply.data.number.replace(/\D/g, "") : "";
      if (reply.ok && n) waNumber = n;
    } catch { /* not connected yet: the links stay without a number */ }
  }
  window.__NETAI_WA__ = waNumber;
  if (window.netaiSettings) window.netaiSettings.whatsapp = waNumber;
  return waNumber;
}

declare global {
  interface Window {
    netaiBridge?: { upload: typeof upload };
    netaiSettings?: { demo: boolean; whatsapp: string };
    __NETAI_WA__?: string;
  }
}

/**
 * Puts the bridge in place for the design's scripts: their `/api/...` fetches
 * are answered here, everything else goes out as before. Returns the undo.
 */
export function installBridge(lang: string): () => void {
  const original = window.fetch.bind(window);
  const route = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    if (!url.startsWith("/api/")) return original(input, init);
    let body: Record<string, unknown> = {};
    try { body = record(JSON.parse(String(init?.body ?? "{}"))); } catch { /* no body */ }
    try {
      if (url === "/api/auth/send-code") return await sendCode(body);
      if (url === "/api/auth/verify") return await verify(body, lang);
      if (url === "/api/auth/name") return await nameAndRegister(body);
      if (url === "/api/auth/logout") return logout();
      if (url === "/api/me") return await me();
      if (url === "/api/whatsapp/choice") return await choose(body);
      if (url === "/api/whatsapp/switch") return await switchWhatsapp(body);
    } catch {
      return json({ ok: false, message: "network" }, 503);
    }
    return json({ ok: false }, 404);
  };
  window.fetch = route as typeof window.fetch;
  window.netaiBridge = { upload };
  window.__NETAI_WA__ = waNumber;
  window.netaiSettings = { demo: false, whatsapp: waNumber };
  const ref = new URLSearchParams(window.location.search).get("ref")?.trim();
  if (ref) rememberLinkCode(ref);
  return () => {
    window.fetch = original;
    delete window.netaiBridge;
  };
}
