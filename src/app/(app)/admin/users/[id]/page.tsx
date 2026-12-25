"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useParams } from "next/navigation";
import { adminAuthHeaders } from "@/lib/deviceId";
import { fmtDate, fmtDateTime, fmtRelative, fmtTbilisi, isFuture } from "@/lib/date";
import PilotThreadsCard from "@/components/PilotThreadsCard";
import AdminPushBlock from "@/components/AdminPushBlock";
import AdminTokensBlock from "@/components/AdminTokensBlock";
import AdminEngagementBlock, { type Engagement } from "@/components/AdminEngagementBlock";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const ACCENT = "#23261F";

const SEARCH_LABELS: Record<string, string> = {
  name: "სახელით",
  tag: "თეგით",
  insight: "ინსაითით",
  second_degree: "მეორე დონის",
  unknown: "უცნობი / ძველი",
};
const INTRO_LABELS: Record<string, string> = {
  pending: "მოლოდინში",
  accepted: "დადასტურებული",
  declined: "უარყოფილი",
};
const TIER_COLOUR_LABELS: Record<string, string> = {
  green: "მწვანე", blue: "ლურჯი", yellow: "ყვითელი", red: "წითელი",
};
const TIER_COLOUR_HEX: Record<string, string> = {
  green: "#3E7A56", blue: "#2F5FA0", yellow: "#B08A1E", red: "#B3402E",
};
const TIMELINE_LABELS: Record<string, string> = {
  signup: "დარეგისტრირდა",
  first_import: "პირველი კონტაქტები აიტვირთა",
  first_search: "პირველი ძებნა",
  first_intro_request: "პირველი გაცნობის მოთხოვნა",
  first_nudge: "პირველი nudge",
  last_active: "ბოლო აქტივობა",
};

type DayCount = { day: string; count: number };

type UserProfile = {
  account: {
    name: string | null; email: string | null; employer: string | null;
    jobPosition: string | null; city: string | null; phones: string[];
    createdAt: string | null; deletedAt: string | null;
    subscriptionTier: string | null; subscriptionStatus: string | null;
    trialEndsAt: string | null; currentPeriodEndsAt: string | null;
    paddleCustomerId: string | null;
  };
  network: {
    contactsCount: number; tagsCount: number; blockedCount: number;
    deceasedCount: number; firstDegree: number | null; secondDegree: number | null;
    tiersByColour?: Record<string, number> | { label: string; count: number }[];
  };
  activity: {
    threadsCount: number; messageCount: number;
    firstActivityAt: string | null; lastActivityAt: string | null;
    activityByDay: DayCount[];
  };
  searches: {
    totalSearches: number; byType: { label: string; count: number }[];
    flaggedCount: number; successfulSearches: number;
    recent: {
      query: string; tool: string; resultCount: number | null; flagged: boolean; createdAt: string | null;
      outcome?: string | null; outcomeReason?: string | null; outcomeWorked?: boolean | null;
    }[];
  };
  outcomes: {
    introRequestsMade: number; introRequestsByStatus: { label: string; count: number }[];
    introRequestsMediated: number; insightsSaved: number; factsSubmitted: number;
    searchOutcomesByRung?: { label: string; count: number }[];
  };
  memory: {
    profile: { key: string; value: string; updatedAt: string | null }[];
    privateContext: Array<{ key?: string; value?: string } | string>;
    nudgesSent: number; notificationFrequencyDays: number | null;
    consecutiveNoOpens: number; lastNudgeAt: string | null;
    pausedUntil: string | null; distressUntil: string | null;
  };
  devices: {
    devices: { deviceId: string; userAgent: string; ip: string; requestCount: number; firstSeen: string | null; lastSeen: string | null }[];
    pushSubscriptionsCount: number;
  };
  timeline: { type: string; at: string }[];
  // Lika, 23 Dec: Netai entry, sessions, conversations, registration, uploads.
  engagement?: Engagement;
  diagnostics?: { block: string; message: string }[];
  // Task 5 (8 Sept): four account-state flags shown as badges up top.
  states?: {
    account_state?: string | null;
    netai_subscriber?: boolean | null;
    old_ally_paid?: boolean | null;
    staff?: boolean | null;
    old_ally_paid_source?: string | null;
  };
  // Task 12 (9 Sept): invite cohort the account registered through, or null.
  cohort?: { code: string; name?: string | null; day: number; trial_days: number; trial_ends_at?: string | null } | null;
  // Task 9 (8 Sept): usage summary. May be absent (diagnostics says why).
  usage?: {
    first_real_task?: { task_id: number | string; title?: string | null; created_at?: string | null; first_action_at?: string | null } | null;
    own_tasks?: number | null;
    tasks_with_action?: number | null;
    helped_on?: { asks_received?: number | null; asks_answered?: number | null; tasks_helped?: number | null } | null;
    feedback_answers?: number | null;
    payments?: {
      first_payments?: { provider?: string; kind?: string; amount_usd?: number; currency?: string; paid_at?: string | null }[];
      recorded_total?: number | null;
      inferred?: { at?: string | null; source?: string }[];
    } | null;
  };
};

const ACCOUNT_STATE_LABEL: Record<string, string> = {
  phonebook_contact: "ტელეფონის წიგნში",
  ally_account: "ძველი Ally ანგარიში",
  netai_user: "Netai მომხმარებელი",
};

function fillDays(data: DayCount[], days = 30): DayCount[] {
  const map = new Map(data.map((d) => [d.day, d.count]));
  const out: DayCount[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    out.push({ day: key, count: map.get(key) ?? 0 });
  }
  return out;
}

function numOrDash(v: number | null | undefined): string {
  return v === null || v === undefined ? "—" : String(v);
}

export default function AdminUserDetailPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;
  const [data, setData] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    setNotFound(false);
    try {
      const res = await fetch(`${BASE_URL}/admin/users/${id}`, { headers: adminAuthHeaders() });
      if (res.status === 401 || res.status === 403) {
        router.replace("/admin/login");
        return;
      }
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false || !json.data) {
        if (json.success === false) { setNotFound(true); return; }
        setError(true);
        return;
      }
      setData(json.data as UserProfile);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [id, router]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="min-h-full bg-gray-50">
      <header className="flex items-center justify-between border-b border-gray-200 bg-white px-6 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          <a href="/admin/users" className="text-sm text-gray-400 hover:text-gray-600 transition">← სია</a>
          <h1 className="text-lg font-bold text-[#23261F]">მომხმარებლის პროფილი</h1>
        </div>
        {!loading && !error && !notFound && (
          <button type="button" onClick={load} className="rounded-xl border border-gray-200 px-4 py-2 text-sm text-gray-600 transition hover:bg-gray-50">განახლება</button>
        )}
      </header>

      <div className="mx-auto max-w-4xl px-4 py-8 flex flex-col gap-6">
        {loading ? (
          <>{[0,1,2,3].map((i)=>(<div key={i} className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm"><div className="mb-4 h-3 w-32 animate-pulse rounded bg-gray-200" /><div className="h-20 w-full animate-pulse rounded-xl bg-gray-100" /></div>))}</>
        ) : notFound ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-sm text-gray-500">მომხმარებელი ვერ მოიძებნა</div>
        ) : error ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-10 flex flex-col items-center gap-4 text-center">
            <p className="text-sm text-gray-500">მონაცემების ჩატვირთვა ვერ მოხერხდა</p>
            <button type="button" onClick={load} className="rounded-xl bg-[#23261F] px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90">ხელახლა ცდა</button>
          </div>
        ) : data ? (
          <>
            {data.diagnostics && data.diagnostics.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                ⚠ ნაწილი მონაცემი ვერ ჩაიტვირთა
              </div>
            )}
            <AccountBlock a={data.account} states={data.states} cohort={data.cohort ?? null} />
            {data.engagement && <AdminEngagementBlock e={data.engagement} />}
            <PilotThreadsCard userId={id} />
            {data.usage && <UsageBlock u={data.usage} />}
            <AdminTokensBlock userId={id} />
            <NetworkBlock n={data.network} />
            <ActivityBlock a={data.activity} />
            <SearchesBlock s={data.searches} />
            <OutcomesBlock o={data.outcomes} />
            <MemoryBlock m={data.memory} />
            <AdminPushBlock userId={id} />
            <DevicesBlock d={data.devices} />
            <TimelineBlock items={data.timeline} />
          </>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- Block 1: Account ---------- */
function AccountBlock({ a, states, cohort }: { a: UserProfile["account"]; states?: UserProfile["states"]; cohort?: UserProfile["cohort"] }) {
  return (
    <Card title="ანგარიში">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xl font-bold text-[#23261F]">{a.name ?? "—"}</span>
        <SubBadge status={a.subscriptionStatus} tier={a.subscriptionTier} />
        {a.deletedAt && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">წაშლილი</span>}
      </div>
      {states && (
        <div className="mt-3 flex flex-wrap gap-2">
          {states.account_state && (
            <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-600">
              {ACCOUNT_STATE_LABEL[states.account_state] ?? states.account_state}
            </span>
          )}
          {states.netai_subscriber && (
            <span className="rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-semibold text-green-700">იხდის (Netai)</span>
          )}
          {states.old_ally_paid && (
            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700" title={states.old_ally_paid_source ?? undefined}>
              ძველ Ally-ში იხდიდა
            </span>
          )}
          {states.staff && (
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">staff</span>
          )}
        </div>
      )}
      {cohort && (
        <p className="mt-3 text-sm text-gray-700" title={cohort.name ?? undefined}>
          ჯგუფი: <span className="font-mono font-semibold">{cohort.code}</span>, დღე {cohort.day}/{cohort.trial_days}
          {cohort.trial_ends_at && <span className="text-xs text-gray-400"> · ტრიალი სრულდება {fmtDate(cohort.trial_ends_at)}</span>}
        </p>
      )}
      {a.phones.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {a.phones.map((p) => (
            <span key={p} className="rounded-full bg-gray-100 px-3 py-1 text-xs text-gray-600">{p}</span>
          ))}
        </div>
      )}
      <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        <KV k="Email" v={a.email ?? "—"} />
        <KV k="დამსაქმებელი" v={a.employer ?? "—"} />
        <KV k="პოზიცია" v={a.jobPosition ?? "—"} />
        <KV k="ქალაქი" v={a.city ?? "—"} />
        <KV k="ანგარიში შეიქმნა (Ally ან Netai)" v={fmtTbilisi(a.createdAt)} />
        <KV k="Trial სრულდება" v={fmtDate(a.trialEndsAt)} />
        <KV k="პერიოდი სრულდება" v={fmtDate(a.currentPeriodEndsAt)} />
        <KV k="Paddle Customer" v={a.paddleCustomerId ?? "—"} />
      </div>
    </Card>
  );
}

/* ---------- Block 1b: Usage (Task 9) ---------- */
function UsageBlock({ u }: { u: NonNullable<UserProfile["usage"]> }) {
  const frt = u.first_real_task;
  const helped = u.helped_on;
  const pay = u.payments;
  return (
    <Card title="გამოყენება">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi value={numOrDash(u.own_tasks)} label="საკუთარი მიზნები" />
        <Kpi value={numOrDash(u.tasks_with_action)} label="ქმედებით" />
        <Kpi value={numOrDash(helped?.asks_answered)} label="უპასუხა კითხვას" />
        <Kpi value={numOrDash(u.feedback_answers)} label="უკუკავშირი" />
      </div>

      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">პირველი რეალური მიზანი</p>
        {frt ? (
          <p className="mt-1 text-sm text-gray-700">
            #{frt.task_id} {frt.title ? `· ${frt.title}` : ""}
            <span className="text-xs text-gray-400"> · შექმნა {fmtDate(frt.created_at)}{frt.first_action_at ? ` · ქმედება ${fmtDate(frt.first_action_at)}` : ""}</span>
          </p>
        ) : (
          <p className="mt-1 text-sm text-gray-400">ჯერ არ არის</p>
        )}
      </div>

      {helped && (
        <p className="mt-3 text-xs text-gray-500">
          დახმარება სხვებზე: {numOrDash(helped.asks_received)} მიღებული · {numOrDash(helped.asks_answered)} ნაპასუხები · {numOrDash(helped.tasks_helped)} მიზანი
        </p>
      )}

      {pay && (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">გადახდები ({numOrDash(pay.recorded_total)})</p>
          {(pay.first_payments ?? []).length > 0 ? (
            <div className="mt-1 flex flex-col gap-1">
              {pay.first_payments!.map((p, i) => (
                <p key={i} className="text-sm text-gray-700">
                  {p.provider} · {p.kind} · {p.amount_usd != null ? `$${p.amount_usd}` : "—"}
                  <span className="text-xs text-gray-400"> · {fmtDate(p.paid_at)}</span>
                </p>
              ))}
            </div>
          ) : (pay.inferred ?? []).length > 0 ? (
            <div className="mt-1 flex flex-col gap-1">
              {pay.inferred!.map((p, i) => (
                <p key={i} className="text-sm text-gray-500">
                  {fmtDate(p.at)} · {p.source} <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-500">სავარაუდო</span>
                </p>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-sm text-gray-400">ჩანაწერი არ არის</p>
          )}
        </div>
      )}
    </Card>
  );
}

/* ---------- Block 2: Network ---------- */
function NetworkBlock({ n }: { n: UserProfile["network"] }) {
  // Task 79 (P0, 9 Sept): the server sends tiersByColour as an ARRAY of
  // { label, count }; Object.entries() on it produced ["0", {…}] pairs and the
  // render blew up on every account with a non-empty tier list. Accept both
  // the array and the legacy object shape.
  const raw = n.tiersByColour;
  const tiers: [string, number][] = Array.isArray(raw)
    ? raw.map((t) => [String(t.label), Number(t.count)] as [string, number])
    : raw
    ? Object.entries(raw).map(([k, v]) => [k, Number(v)] as [string, number])
    : [];
  return (
    <Card title="ქსელი">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Kpi value={String(n.contactsCount)} label="კონტაქტები" />
        <Kpi value={String(n.tagsCount)} label="თეგები" />
        <Kpi value={String(n.blockedCount)} label="დაბლოკილი" />
        <Kpi value={String(n.deceasedCount)} label="გარდაცვლილი" />
        <Kpi value={numOrDash(n.firstDegree)} label="1-ლი დონე" />
        <Kpi value={numOrDash(n.secondDegree)} label="მე-2 დონე" />
      </div>
      {tiers.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {tiers.map(([colour, count]) => (
            <span
              key={colour}
              className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 px-3 py-1 text-xs font-semibold"
            >
              <i
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ background: TIER_COLOUR_HEX[colour] ?? "#8E8A7A" }}
              />
              {TIER_COLOUR_LABELS[colour] ?? colour}: {count}
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ---------- Block 3: Activity ---------- */
function ActivityBlock({ a }: { a: UserProfile["activity"] }) {
  const filled = fillDays(a.activityByDay);
  return (
    <Card title="აქტივობა">
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi value={String(a.threadsCount)} label="საუბრები, სადაც დაწერა" />
        <Kpi value={String(a.messageCount)} label="მესიჯები, ორივე მხრიდან" />
        <Kpi value={fmtTbilisi(a.firstActivityAt)} label="მისი პირველი მესიჯი" small />
        <Kpi value={fmtTbilisi(a.lastActivityAt)} label="მისი ბოლო მესიჯი" small />
      </div>
      {a.activityByDay.length === 0 ? <Empty /> : <BarChart data={filled} />}
    </Card>
  );
}

/* ---------- Block 4: Searches ---------- */
function SearchesBlock({ s }: { s: UserProfile["searches"] }) {
  const successPct = s.totalSearches > 0 ? Math.round((s.successfulSearches / s.totalSearches) * 100) : null;
  return (
    <Card title="ძებნები">
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi value={String(s.totalSearches)} label="სულ ძებნა" />
        <Kpi value={String(s.successfulSearches)} label="წარმატებული" />
        <Kpi value={successPct === null ? "—" : `${successPct}%`} label="წარმატების %" />
        <div className="rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
          <p className={`text-2xl font-bold ${s.flaggedCount > 0 ? "text-red-600" : "text-[#23261F]"}`}>{s.flaggedCount}</p>
          <p className="mt-0.5 text-xs text-gray-500">დაფლაგული</p>
        </div>
      </div>

      {s.byType.length > 0 && (
        <div className="mb-4">
          <HBars items={s.byType.map((b) => ({ label: SEARCH_LABELS[b.label] ?? b.label, count: b.count }))} />
        </div>
      )}

      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">ბოლო ძებნები</h3>
      {s.recent.length === 0 ? (
        <Empty />
      ) : (
        <div className="flex flex-col divide-y divide-gray-100">
          {s.recent.map((r, i) => (
            <div key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="break-words text-gray-700">{r.query || "—"}</p>
                <p className="text-xs text-gray-400">
                  {SEARCH_LABELS[r.tool] ?? r.tool} · {fmtRelative(r.createdAt)}
                  {r.outcome && ` · ${r.outcome}${r.outcomeReason ? ` (${r.outcomeReason})` : ""}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {r.flagged && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">flagged</span>}
                {r.outcomeWorked === true && <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-700">გამოვიდა</span>}
                {r.outcomeWorked === false && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-500">არ გამოვიდა</span>}
                <span className="text-xs text-gray-500">{r.resultCount === null ? "—" : `${r.resultCount} შდგ.`}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ---------- Block 5: Outcomes ---------- */
function OutcomesBlock({ o }: { o: UserProfile["outcomes"] }) {
  return (
    <Card title="შედეგები">
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi value={String(o.introRequestsMade)} label="გაცნობის მოთხ." />
        <Kpi value={String(o.introRequestsMediated)} label="შუამავლობა" />
        <Kpi value={String(o.insightsSaved)} label="ინსაითები" />
        <Kpi value={String(o.factsSubmitted)} label="ფაქტები" />
      </div>
      {o.introRequestsByStatus.length > 0 ? (
        <HBars items={o.introRequestsByStatus.map((b) => ({ label: INTRO_LABELS[b.label] ?? b.label, count: b.count }))} />
      ) : (
        <Empty />
      )}
      {o.searchOutcomesByRung && o.searchOutcomesByRung.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">ძებნის შედეგი საფეხურით</h3>
          <HBars items={o.searchOutcomesByRung} />
        </div>
      )}
    </Card>
  );
}

/* ---------- Block 6: Memory ---------- */
function MemoryBlock({ m }: { m: UserProfile["memory"] }) {
  const [showPrivate, setShowPrivate] = useState(false);
  const distress = isFuture(m.distressUntil);
  const paused = isFuture(m.pausedUntil);
  return (
    <Card title="AI მეხსიერება">
      {(distress || paused) && (
        <div className="mb-4 flex flex-wrap gap-2">
          {distress && <span className="rounded-lg bg-red-100 px-3 py-1.5 text-xs font-bold text-red-700">⚠ distress, ფრთხილად</span>}
          {paused && <span className="rounded-lg bg-orange-100 px-3 py-1.5 text-xs font-semibold text-orange-700">nudge შეჭერებულია</span>}
        </div>
      )}

      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">პროფილი</h3>
      {m.profile.length === 0 ? (
        <Empty />
      ) : (
        <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {m.profile.map((p) => <KV key={p.key} k={p.key} v={p.value} />)}
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Kpi value={String(m.nudgesSent)} label="nudge გაგზავნილი" />
        <Kpi value={numOrDash(m.notificationFrequencyDays)} label="სიხშირე (დღე)" />
        <Kpi value={String(m.consecutiveNoOpens)} label="ზედიზედ გაუხსნელი" />
      </div>
      <p className="mt-2 text-xs text-gray-400">ბოლო nudge: {fmtRelative(m.lastNudgeAt)}</p>

      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-amber-800">🔒 კონფიდენციალური კონტექსტი</span>
          <button type="button" onClick={() => setShowPrivate((v) => !v)} className="text-xs font-medium text-amber-700 underline">
            {showPrivate ? "დამალვა" : "გამოაჭინე"}
          </button>
        </div>
        {showPrivate && (
          m.privateContext.length === 0 ? (
            <p className="mt-2 text-xs text-gray-400">ჯერ მონაცემი არ არის</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-1">
              {m.privateContext.map((c, i) => (
                <li key={i} className="break-words text-xs text-gray-700">
                  {typeof c === "string" ? c : `${c.key ?? ""}: ${c.value ?? ""}`}
                </li>
              ))}
            </ul>
          )
        )}
      </div>
    </Card>
  );
}

/* ---------- Block 7: Devices ---------- */
function DevicesBlock({ d }: { d: UserProfile["devices"] }) {
  return (
    <Card title="მოწყობილობები">
      <p className="mb-3 text-xs text-gray-500">Push გამოწერები: <span className="font-semibold text-gray-700">{d.pushSubscriptionsCount}</span></p>
      {d.devices.length === 0 ? (
        <Empty />
      ) : (
        <div className="flex flex-col gap-2">
          {d.devices.map((dev) => (
            <div key={dev.deviceId} className="rounded-xl border border-gray-100 bg-gray-50 p-3 text-xs">
              <p className="break-words font-medium text-gray-700">{dev.userAgent || "—"}</p>
              <p className="mt-1 text-gray-400">IP: {dev.ip || "—"} · {dev.requestCount} მოთხ.</p>
              <p className="text-gray-400">{fmtRelative(dev.firstSeen)} → {fmtRelative(dev.lastSeen)}</p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ---------- Block 8: Timeline ---------- */
function TimelineBlock({ items }: { items: UserProfile["timeline"] }) {
  return (
    <Card title="ქრონოლოგია">
      {items.length === 0 ? (
        <Empty />
      ) : (
        <div className="flex flex-col">
          {items.map((t, i) => (
            <div key={i} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span className="mt-1 h-2.5 w-2.5 rounded-full" style={{ background: ACCENT }} />
                {i < items.length - 1 && <span className="w-px flex-1 bg-gray-200" />}
              </div>
              <div className="pb-4">
                <p className="text-sm font-medium text-gray-700">{TIMELINE_LABELS[t.type] ?? t.type}</p>
                <p className="text-xs text-gray-400">{fmtDateTime(t.at)}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ---------- Shared UI ---------- */
function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-gray-500">{title}</h2>
      {children}
    </section>
  );
}
function Kpi({ value, label, small }: { value: string; label: string; small?: boolean }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
      <p className={`font-bold text-[#23261F] ${small ? "text-sm" : "text-2xl"}`}>{value}</p>
      <p className="mt-0.5 text-xs text-gray-500">{label}</p>
    </div>
  );
}
function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-gray-50 py-1.5 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <span className="shrink-0 text-gray-400">{k}</span>
      <span className="break-words font-medium text-gray-700 sm:text-right">{v}</span>
    </div>
  );
}
function Empty() {
  return <div className="flex h-16 items-center justify-center rounded-xl bg-gray-50 text-sm text-gray-400">ჯერ მონაცემი არ არის</div>;
}
function SubBadge({ status, tier }: { status: string | null; tier: string | null }) {
  const map: Record<string, { label: string; cls: string }> = {
    trialing: { label: "Trial", cls: "bg-blue-100 text-blue-700" },
    active: { label: "აქტიური", cls: "bg-green-100 text-green-700" },
    past_due: { label: "გადახდა", cls: "bg-red-100 text-red-700" },
    canceled: { label: "გაუქმებული", cls: "bg-orange-100 text-orange-700" },
    inactive: { label: "უფასო", cls: "bg-gray-100 text-gray-500" },
  };
  const b = (status && map[status]) || map.inactive;
  const label = tier && status === "active" ? `${tier} · ${b.label}` : b.label;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.cls}`}>{label}</span>;
}
function BarChart({ data }: { data: DayCount[] }) {
  const W = 320, H = 90;
  const max = Math.max(1, ...data.map((d) => d.count));
  const gap = 1;
  const barW = W / data.length - gap;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full" style={{ height: 90 }}>
      {data.map((d, i) => {
        const h = (d.count / max) * (H - 4);
        return <rect key={d.day} x={i * (barW + gap)} y={H - h} width={barW} height={h} rx={1} fill={ACCENT} opacity={0.85}><title>{`${d.day}: ${d.count}`}</title></rect>;
      })}
    </svg>
  );
}
function HBars({ items }: { items: { label: string; count: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <div className="flex flex-col gap-2">
      {items.map((it) => (
        <div key={it.label} className="flex items-center gap-2">
          <span className="w-24 shrink-0 truncate text-xs text-gray-600">{it.label}</span>
          <div className="h-4 flex-1 overflow-hidden rounded bg-gray-100">
            <div className="h-full rounded" style={{ width: `${Math.max(2, (it.count / max) * 100)}%`, background: ACCENT, opacity: 0.85 }} />
          </div>
          <span className="w-8 shrink-0 text-right text-xs font-semibold text-gray-700">{it.count}</span>
        </div>
      ))}
    </div>
  );
}
