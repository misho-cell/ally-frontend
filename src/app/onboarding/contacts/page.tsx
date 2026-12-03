"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { authHeaders } from "@/lib/deviceId";
import { getLocale } from "@/lib/i18n";
import { skipOnboarding } from "@/lib/user";
import SheetPage from "@/components/SheetPage";
import { normalizeVcfPhones, withoutPhotos } from "@/lib/vcfPhones";
import { PUSH_PROMPT_DISMISS_KEY, PUSH_WORDS } from "@/components/PushPrompt";
import { ensurePushSubscription, pushState } from "@/lib/push";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
// FT-6 (2 Sept): "which step am I on" (as opposed to "is onboarding done at
// all") is purely client-side UI state — the backend confirmed this is the
// right place for it. Without it, a refresh during the matched-contacts
// screen lost the already-picked contacts and dropped the user back to the
// very start, even though the server-side onboarding status hadn't changed.
const PENDING_KEY = "netai_onboarding_pending";

const L = {
  en: {
    uploaded: "Contacts uploaded!",
    added: "Added",
    skipped: "Skipped",
    start: "Start",
    title: "Import your contacts",
    syncTitle: "Contact sync",
    backProfile: "Back to profile",
    body: "Netai uses your contacts to help you work your network.",
    shareContacts: "Share contacts",
    uploadVcf: "Upload .vcf file",
    skip: "Skip",
    importError: "Couldn't import contacts",
    alreadyHereTitle: "Already here waiting for you",
    alreadyHereBody: "These people from your contacts are already on Netai:",
    continueImport: "Continue",
    // #374 (2 Oct). A web page cannot see the phonebook change after the
    // first import, so contacts added to the phone later never reached the
    // server. The same picker is reachable from the profile now, and this is
    // what it says there: it is not a first import and must not read like one.
    addMoreTitle: "Add new contacts",
    addMoreBody: "Pick the people you have saved since last time. Anyone already here is left exactly as they are.",
    // Re-importing is now cheap and safe on the server, so most of a repeat
    // run is people it already had. Without this line the screen would say
    // "Added 0" and read as a failure, when nothing was wrong and nothing
    // was lost: "nothing new" and "nothing happened" are different answers.
    unchanged: "Already saved",
    backToProfile: "Done",
  },
  ka: {
    uploaded: "კონტაქტები აიტვირთა!",
    added: "დაემატა",
    skipped: "გამოტოვებულია",
    start: "დაწყება",
    title: "ატვირთე შენი კონტაქტები",
    syncTitle: "კონტაქტების სინქრონი",
    backProfile: "პროფილში დაბრუნება",
    body: "Netai შენს კონტაქტებს იყენებს, რომ შენი ქსელით დაგეხმაროს.",
    shareContacts: "კონტაქტების გაზიარება",
    uploadVcf: "ატვირთე .vcf ფაილი",
    skip: "გამოტოვება",
    importError: "კონტაქტები ვერ აიტვირთა",
    alreadyHereTitle: "აქ უკვე გელოდებიან",
    alreadyHereBody: "შენი კონტაქტებიდან ეს ადამიანები უკვე Netai-ზეა:",
    continueImport: "გაგრძელება",
    addMoreTitle: "ახალი კონტაქტების დამატება",
    addMoreBody: "აირჩიე ის ადამიანები, ვინც ბოლო დროს შეინახე. ვინც უკვე აქაა, ხელუხლებელი დარჩება.",
    unchanged: "უკვე შენახული",
    backToProfile: "მზადაა",
  },
};

// `unchanged` arrives from deployments after 2 Oct; absent on older ones,
// which is why it is optional and simply not drawn when it is missing.
type ImportResult = { imported: number; skipped: number; unchanged?: number };
type PendingContact = { name: string; phones: string[]; email?: string; city?: string };

// 3 Dec (Lika): a refused upload drew the success card with blank counts, so
// "nothing was saved" looked like "saved". Only a 2xx reply carrying the counts
// is a result; anything else is the error it is.
function importResultFrom(ok: boolean, json: unknown): ImportResult | null {
  if (!ok || typeof json !== "object" || json === null) return null;
  const body = json as { success?: unknown; data?: unknown };
  if (body.success === false) return null;
  const data = (body.data ?? json) as Partial<ImportResult>;
  if (typeof data.imported !== "number" || typeof data.skipped !== "number") return null;
  return data as ImportResult;
}

export default function OnboardingContactsPage() {
  const s = L[getLocale()];
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState("");
  const [hasContactsApi, setHasContactsApi] = useState(false);
  // #374: the same screen, reached from the profile to add contacts saved
  // since the first import. Read from the location rather than useSearchParams
  // to keep this page out of that hook's Suspense requirement.
  const [fromProfile, setFromProfile] = useState(false);
  // T4 (26 Aug): between permission grant and the actual import, show who
  // from the picked contacts already has a Netai account.
  const [matchedNames, setMatchedNames] = useState<string[] | null>(null);
  const [pendingContacts, setPendingContacts] = useState<PendingContact[] | null>(null);
  // #6700 (Giorgi): right after the contacts, one step asks for
  // notifications. null = not shown; "ask" offers the system prompt, "ios"
  // is an iPhone in a browser tab, where asking does nothing and the step
  // says how to add the app instead. Words are the home card's (PushPrompt),
  // already live, until Giorgi gives this step its own.
  const [pushStep, setPushStep] = useState<null | "ask" | "ios" | "busy">(null);

  useEffect(() => {
    setHasContactsApi(
      typeof navigator !== "undefined" && "contacts" in navigator
    );
    try {
      setFromProfile(new URLSearchParams(window.location.search).get("from") === "profile");
    } catch {}
    // Restore the matched-contacts step across a refresh — the OS picker
    // can't be replayed, but the names/contacts it already returned can be.
    try {
      const raw = sessionStorage.getItem(PENDING_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { matchedNames: string[]; pendingContacts: PendingContact[] };
        if (saved.matchedNames?.length && saved.pendingContacts?.length) {
          setMatchedNames(saved.matchedNames);
          setPendingContacts(saved.pendingContacts);
        }
      }
    } catch {}
  }, []);

  function rememberPending(names: string[], contacts: PendingContact[]) {
    setMatchedNames(names);
    setPendingContacts(contacts);
    try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ matchedNames: names, pendingContacts: contacts })); } catch {}
  }

  // Onboarding ends here: the notifications step when there is still
  // something to ask, home otherwise. From the profile it is never shown.
  function finish() {
    if (fromProfile) {
      router.replace("/profile");
      return;
    }
    const state = pushState();
    if (state === "unasked") setPushStep("ask");
    else if (state === "needs-pwa") setPushStep("ios");
    else router.replace("/chat");
  }

  function leavePushStep() {
    // Answered here, so the home card does not ask the same thing again.
    try { localStorage.setItem(PUSH_PROMPT_DISMISS_KEY, "1"); } catch {}
    router.replace("/chat");
  }

  async function enablePush() {
    setPushStep("busy");
    // Whatever the answer (on, refused, failed), the person moves on: the
    // profile's diagnostics still say what happened.
    await ensurePushSubscription(true);
    leavePushStep();
  }

  function forgetPending() {
    try { sessionStorage.removeItem(PENDING_KEY); } catch {}
  }

  async function doImport(contacts: PendingContact[]) {
    setLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/contacts/import`, {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ contacts }),
      });
      const imported = importResultFrom(res.ok, await res.json().catch(() => null));
      if (imported === null) throw new Error(s.importError);
      setResult(imported);
      forgetPending();
    } catch (err) {
      setError(err instanceof Error ? err.message : s.importError);
    } finally {
      setLoading(false);
    }
  }

  async function importAndroid() {
    setError("");
    setLoading(true);
    try {
      if (!navigator.contacts) throw new Error(s.importError);
      const raw = await navigator.contacts.select(
        ["name", "tel", "email", "address"],
        { multiple: true }
      );
      const contacts: PendingContact[] = raw
        .map((c): PendingContact => ({
          name: c.name?.[0] ?? "",
          phones: c.tel ?? [],
          email: c.email?.[0],
          city: c.address?.[0]?.city,
        }))
        .filter((c) => c.name && c.phones.length > 0);

      // T4: check who's already on Netai before the real import. Best-effort
      // — if the match call fails, just import straight away.
      try {
        const phones = contacts.flatMap((c) => c.phones);
        const matchRes = await fetch(`${BASE_URL}/profile/match-existing-contacts`, {
          method: "POST",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ phones }),
        });
        const matchJson = await matchRes.json();
        const names: string[] = matchJson?.data?.names ?? matchJson?.names ?? [];
        if (matchRes.ok && names.length > 0) {
          rememberPending(names, contacts);
          setLoading(false);
          return;
        }
      } catch {}

      await doImport(contacts);
    } catch (err) {
      setError(err instanceof Error ? err.message : s.importError);
      setLoading(false);
    }
  }

  async function importVcf(file: File) {
    setError("");
    setLoading(true);
    try {
      // Launch day: local Georgian numbers get +995 before the upload; photos are dropped (lib/vcfPhones).
      const vcfContent = normalizeVcfPhones(withoutPhotos(await file.text()));
      const res = await fetch(`${BASE_URL}/contacts/import-vcf`, {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ vcfContent }),
      });
      const imported = importResultFrom(res.ok, await res.json().catch(() => null));
      if (imported === null) throw new Error(s.importError);
      setResult(imported);
      forgetPending();
    } catch (err) {
      setError(err instanceof Error ? err.message : s.importError);
    } finally {
      setLoading(false);
    }
  }

  // FIXED2 `sync`: opened from the profile this is the contact sync sheet,
  // in the sheet's frame with its back and close buttons. During onboarding
  // it keeps its own centred card, since there is no profile to go back to.
  const frame = (inner: React.ReactNode) =>
    fromProfile ? (
      <SheetPage title={s.syncTitle} backHref="/profile" backLabel={s.backProfile}>{inner}</SheetPage>
    ) : (
      <div className="flex min-h-full flex-col items-center justify-center px-4" style={{ background: "var(--bg)" }}>{inner}</div>
    );
  const cardCls = fromProfile ? "nx-card" : "card w-full max-w-sm p-8";

  if (pushStep) {
    const p = PUSH_WORDS[getLocale()];
    const ios = pushStep === "ios";
    return (
      frame(
        <div className={`${cardCls} flex flex-col gap-5`}>
          <div className="flex flex-col gap-1">
            <h1 style={{ font: "500 22px/28px var(--font-bricolage)", color: "var(--ink)" }}>{ios ? p.iosTitle : p.title}</h1>
            <p className="text-sm" style={{ color: "var(--ink-soft)" }}>{ios ? p.iosBody : p.body}</p>
          </div>
          <div className="flex flex-col gap-3">
            {!ios && (
              <button type="button" onClick={() => void enablePush()} disabled={pushStep === "busy"} className="btn-primary h-12">
                {pushStep === "busy" ? <Spinner /> : p.enable}
              </button>
            )}
            <button
              type="button"
              onClick={leavePushStep}
              disabled={pushStep === "busy"}
              className={ios ? "btn-primary h-12" : "text-sm py-2 transition-colors hover:text-[var(--ink)]"}
              style={ios ? undefined : { color: "var(--ink-soft)" }}
            >
              {ios ? s.continueImport : p.later}
            </button>
          </div>
        </div>
      )
    );
  }

  if (matchedNames && pendingContacts) {
    return (
      frame(
        <div className={`${cardCls} flex flex-col gap-5`}>
          <div className="flex flex-col gap-1">
            <h1 style={{ font: "500 22px/28px var(--font-bricolage)", color: "var(--ink)" }}>{s.alreadyHereTitle}</h1>
            <p className="text-sm" style={{ color: "var(--ink-soft)" }}>{s.alreadyHereBody}</p>
          </div>
          <ul className="flex flex-col gap-2">
            {matchedNames.map((name) => (
              <li
                key={name}
                className="flex items-center gap-2.5 px-3 py-2"
                style={{ background: "var(--sidebar-bg)", borderRadius: "var(--radius-tile)" }}
              >
                <span className="initial-avatar" style={{ width: 28, height: 28, fontSize: "12px" }}>
                  {name.charAt(0).toUpperCase()}
                </span>
                <span style={{ fontSize: "14px", color: "var(--ink)" }}>{name}</span>
              </li>
            ))}
          </ul>
          <button
            onClick={() => doImport(pendingContacts)}
            disabled={loading}
            className="btn-primary h-12"
          >
            {loading ? <Spinner /> : s.continueImport}
          </button>
        </div>
      )
    );
  }

  if (result) {
    return (
      frame(
        <div className={`${cardCls} flex flex-col items-center gap-5 text-center`}>
          <div className="flex h-14 w-14 items-center justify-center rounded-full" style={{ background: "var(--accent-tint)" }}>
            <svg className="h-7 w-7" style={{ color: "var(--accent)" }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <div>
            <p className="text-lg font-semibold" style={{ color: "var(--ink)" }}>{s.uploaded}</p>
            <p className="mt-1 text-sm" style={{ color: "var(--ink-soft)" }}>
              {s.added}: {result.imported} &nbsp;&middot;&nbsp; {s.skipped}: {result.skipped}
              {typeof result.unchanged === "number" && (
                <> &nbsp;&middot;&nbsp; {s.unchanged}: {result.unchanged}</>
              )}
            </p>
          </div>
          <button
            onClick={finish}
            className="btn-primary w-full h-12"
          >
            {fromProfile ? s.backToProfile : s.start}
          </button>
        </div>
      )
    );
  }

  return (
    frame(
      <div className={`${cardCls} flex flex-col gap-6`}>
        <div className="flex flex-col gap-1">
          <h1 style={{ font: "500 22px/28px var(--font-bricolage)", color: "var(--ink)" }}>
            {fromProfile ? s.addMoreTitle : s.title}
          </h1>
          <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
            {fromProfile ? s.addMoreBody : s.body}
          </p>
        </div>

        {error && (
          <div
            className="px-4 py-3 text-sm"
            style={{ background: "var(--terra-tint)", color: "var(--danger)", borderRadius: "var(--radius-tile)" }}
          >
            {error}
          </div>
        )}

        <div className="flex flex-col gap-3">
          {hasContactsApi ? (
            <button onClick={importAndroid} disabled={loading} className="btn-primary h-12">
              {loading ? (
                <Spinner />
              ) : (
                <>
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  {s.shareContacts}
                </>
              )}
            </button>
          ) : (
            <label className="btn-primary h-12 cursor-pointer">
              {loading ? (
                <Spinner />
              ) : (
                <>
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                  </svg>
                  {s.uploadVcf}
                </>
              )}
              <input
                type="file"
                accept=".vcf"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) importVcf(file);
                }}
              />
            </label>
          )}

          <button
            type="button"
            onClick={() => {
              forgetPending();
              // #374: only an onboarding visit may mark onboarding skipped.
              // Pressed from the profile this is "not now", by somebody who
              // finished onboarding long ago, and it must not write anything
              // about a step they already completed.
              if (!fromProfile) skipOnboarding();
              finish();
            }}
            className="text-sm py-2 transition-colors hover:text-[var(--ink)]"
            style={{ color: "var(--ink-soft)" }}
          >
            {s.skip}
          </button>
        </div>
      </div>
    )
  );
}

function Spinner() {
  return <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />;
}
