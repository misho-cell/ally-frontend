"use client";

import { useState, useEffect } from "react";
import { apiFetch, ApiError } from "@/lib/api";
import { unwrapData, pickArray, recordItems, isRecord } from "@/lib/payload";
import { previewLine } from "@/lib/titles";
import { fmtTbilisi } from "@/lib/date";

// Task 16 (9 Sept, D147): during the pilot the founder's admin login can read
// any user↔Netai conversation from the user page. Lika, 23 Dec: reopened for
// the named admin logins on the server's list, inside the same bounded window. Any 403 (other admin, pilot
// ended, switched off) hides the card entirely — it is not an error. Nothing
// is written on the user's side. The route disables itself after 15 Oct.

type Thread = { id: number | string; type?: string; title?: string | null; status?: string | null; status_line?: string | null; last_message?: string | null; updated_at?: string | null };
type Message = {
  role?: string;
  // 20 Sept: the engine's own turns — the [მოვლენა] events and the
  // (სისტემური შენიშვნა) nudges — are stored with role "user", because the
  // model API needs a user turn to answer at all. So role alone cannot say
  // who spoke, and drawing by role put the server's words in the owner's
  // bubble: 214 rows over three days attributed to a person who never wrote
  // them. `kind` is the field that actually carries the distinction and the
  // endpoint has always sent it.
  kind?: string;
  // 20 Sept (row 132): which model wrote this text. Diagnostic only, and
  // deliberately not shown in the owner's own chat — putting a model name
  // under every reply is a visible product change, and neither the backend
  // nor I get to make that quietly. It lives here, where reading is already
  // the whole purpose.
  //
  // null means NOBODY IS RECORDED, not "Claude wrote it". An unrecorded
  // answer and an answer known to come from a given model are different
  // facts, so the empty case says so rather than leaving a blank.
  answered_by?: string | null;
  content?: string;
  created_at?: string | null;
};

// The owner's own words are the only thing that gets the owner's bubble.
const KIND_LABEL: Record<string, string> = {
  event: "სერვერის ჩანაწერი",
  step: "ნაბიჯი",
  pending: "მოლოდინში",
  error: "შეცდომა",
};
const KIND_CLS: Record<string, string> = {
  event: "border-amber-200 bg-amber-50 text-amber-900",
  step: "border-gray-200 bg-white text-gray-500",
  pending: "border-blue-200 bg-blue-50 text-blue-900",
  error: "border-red-200 bg-red-50 text-red-700",
};

function fmt(iso?: string | null): string {
  return iso ? fmtTbilisi(iso) : "";
}

type Unanswered = { threadId: number | null; content: string; createdAt: string };

// Lika, 23 Dec: a person's line is unanswered when nothing Netai said in that
// conversation came after it, the server's own rule for the count on the
// page. Only plain messages take part: a step or an error is not an answer.
function unansweredIndexes(ms: Message[]): Set<number> {
  let lastAnswer = -1;
  ms.forEach((m, i) => { if ((m.kind ?? "message") === "message" && m.role === "assistant") lastAnswer = i; });
  const out = new Set<number>();
  ms.forEach((m, i) => { if ((m.kind ?? "message") === "message" && m.role === "user" && i > lastAnswer) out.add(i); });
  return out;
}

export default function PilotThreadsCard({ userId }: { userId: string }) {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  // Task 16 (10 Sept): a 403 now names which admin id was seen — show that
  // one line instead of hiding, so the right id is known on first check.
  const [forbidden, setForbidden] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Record<string, Message[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [unanswered, setUnanswered] = useState<Unanswered[] | null>(null);

  useEffect(() => {
    let alive = true;
    apiFetch<unknown>(`/admin/pilot/unanswered?user_id=${encodeURIComponent(userId)}`, { admin: true })
      .then((res) => {
        const d = unwrapData(res);
        if (alive) setUnanswered(recordItems(pickArray(isRecord(d) ? d : {}, ["messages"])) as Unanswered[]);
      })
      // The threads read below says why when the reader refuses; this list
      // simply stays hidden, never drawn as „none".
      .catch(() => { if (alive) setUnanswered(null); });
    return () => { alive = false; };
  }, [userId]);

  useEffect(() => {
    let alive = true;
    apiFetch<unknown>(`/admin/pilot/threads?user_id=${encodeURIComponent(userId)}`, { admin: true })
      .then((res) => { if (alive) setThreads(recordItems(pickArray(unwrapData(res), ["threads"])) as Thread[]); })
      .catch((err) => {
        if (!alive) return;
        if (err instanceof ApiError && err.status === 403) { setForbidden(err.message || "403"); return; }
        setError(err instanceof ApiError ? err.message : "ჩატვირთვა ვერ მოხერხდა");
        setThreads([]);
      });
    return () => { alive = false; };
  }, [userId]);

  if (forbidden) {
    return (
      <div className="rounded-2xl border border-gray-200 bg-white px-6 py-4 shadow-sm">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">საუბრები (პილოტი)</h2>
        <p className="mt-1 text-xs text-gray-400">{forbidden}</p>
      </div>
    );
  }

  async function open(t: Thread) {
    const key = String(t.id);
    if (openId === key) { setOpenId(null); return; }
    setOpenId(key);
    if (messages[key]) return;
    try {
      const res = await apiFetch<unknown>(`/admin/pilot/threads/${encodeURIComponent(key)}/messages`, { admin: true });
      const d = unwrapData(res);
      const arr = recordItems(pickArray(isRecord(d) ? d : {}, ["messages"])) as Message[];
      setMessages((prev) => ({ ...prev, [key]: arr }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ჩატვირთვა ვერ მოხერხდა");
    }
  }

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-gray-500">საუბრები (პილოტი)</h2>
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
      {unanswered && unanswered.length > 0 && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-800">უპასუხოდ დარჩენილი მესიჯები ({unanswered.length})</p>
          <div className="flex flex-col gap-2">
            {unanswered.map((u, i) => (
              <div key={i} className="text-sm text-amber-900">
                <span className="text-xs text-amber-700">{fmt(u.createdAt)}{u.threadId !== null ? ` · #${u.threadId}` : ""}</span>
                <p className="whitespace-pre-wrap break-words">{u.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      {threads === null ? (
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-gray-200 border-t-[#23261F] inline-block" />
      ) : threads.length === 0 ? (
        <p className="text-sm text-gray-400">საუბარი არ არის</p>
      ) : (
        <div className="flex flex-col gap-2">
          {threads.map((t) => {
            const key = String(t.id);
            const isOpen = openId === key;
            const ms = messages[key];
            const unansweredAt = ms ? unansweredIndexes(ms) : new Set<number>();
            return (
              <div key={key} className="rounded-xl border border-gray-100">
                <button type="button" onClick={() => open(t)} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-gray-400">#{key}</span>
                      <span className="text-sm font-semibold text-[#23261F] truncate">{t.title || "—"}</span>
                      {t.type && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-500">{t.type}</span>}
                      {t.status && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-500">{t.status}</span>}
                    </div>
                    {t.last_message && <p className="mt-0.5 truncate text-xs text-gray-500">{previewLine(t.last_message)}</p>}
                  </div>
                  <span className="shrink-0 text-xs text-gray-400">{fmt(t.updated_at)} {isOpen ? "▾" : "▸"}</span>
                </button>
                {isOpen && (
                  <div className="border-t border-gray-100 px-4 py-3 flex flex-col gap-2">
                    {!ms ? (
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-gray-200 border-t-[#23261F] inline-block" />
                    ) : ms.length === 0 ? (
                      <p className="text-xs text-gray-400">შეტყობინება არ არის</p>
                    ) : ms.map((m, i) => {
                      const kind = m.kind ?? "message";
                      // Anything that is not a plain message is the machine's,
                      // whatever its role says. It gets a labelled full-width
                      // row so it can never read as something a person typed.
                      if (kind !== "message") {
                        return (
                          <div
                            key={i}
                            className={`rounded-xl border px-3 py-2 text-xs whitespace-pre-wrap break-words ${KIND_CLS[kind] ?? "border-gray-200 bg-white text-gray-500"}`}
                          >
                            <div className="mb-1 flex items-center gap-2">
                              <span className="text-[10px] font-semibold uppercase tracking-wide">
                                {KIND_LABEL[kind] ?? kind}
                              </span>
                              {m.created_at && <span className="ml-auto text-[10px] opacity-60">{fmt(m.created_at)}</span>}
                            </div>
                            {m.content}
                          </div>
                        );
                      }
                      const mine = m.role === "user";
                      const left = unansweredAt.has(i);
                      return (
                        <div key={i} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm whitespace-pre-wrap break-words ${mine ? "self-end bg-[#23261F] text-white" : "self-start bg-gray-100 text-gray-800"} ${left ? "ring-2 ring-amber-400" : ""}`}>
                          <div className={`mb-1 text-[10px] font-semibold uppercase tracking-wide ${mine ? "text-white/70" : "text-gray-500"}`}>
                            {mine ? "მომხმარებელი" : "Netai"}{left ? " · უპასუხოდ დარჩა" : ""}
                          </div>
                          {m.content}
                          <div className={`mt-1 flex flex-wrap items-center gap-2 text-[10px] ${mine ? "text-white/60" : "text-gray-400"}`}>
                            {m.created_at && <span>{fmt(m.created_at)}</span>}
                            {/* Only on the assistant's side; a person's own
                                message has no model behind it to name. */}
                            {!mine && (
                              <span className="ml-auto font-mono">
                                {m.answered_by ? m.answered_by : "მოდელი არ ჩაწერილა"}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
