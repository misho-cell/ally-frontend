"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { adminAuthHeaders } from "@/lib/deviceId";
import { fmtRelative, fmtTbilisi } from "@/lib/date";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type UserListItem = {
  id: string;
  name: string | null;
  phones: string[];
  city: string | null;
  subscriptionStatus: string | null;
  createdAt: string | null;
  lastActiveAt: string | null;
  // Lika, 23 Dec: the earliest thing they did in Netai themselves; null = never came in.
  netaiFirstEntryAt: string | null;
  contactsCount: number;
};

const SUB_BADGE: Record<string, { label: string; cls: string }> = {
  trialing: { label: "Trial", cls: "bg-blue-100 text-blue-700" },
  active: { label: "აქტიური", cls: "bg-green-100 text-green-700" },
  past_due: { label: "გადახდა", cls: "bg-red-100 text-red-700" },
  canceled: { label: "გაუქმებული", cls: "bg-orange-100 text-orange-700" },
  inactive: { label: "უფასო", cls: "bg-gray-100 text-gray-500" },
};

function SubBadge({ status }: { status: string | null }) {
  const b = (status && SUB_BADGE[status]) || SUB_BADGE.inactive;
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.cls}`}>{b.label}</span>
  );
}

export default function AdminUsersPage() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [subscribed, setSubscribed] = useState(true); // default: subscribers only
  // Lika, 23 Dec: by the Tbilisi day a person first came into Netai; either side may be empty.
  const [entryFrom, setEntryFrom] = useState("");
  const [entryTo, setEntryTo] = useState("");
  const [users, setUsers] = useState<UserListItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(
    async (query: string, subsOnly: boolean, from: string, to: string) => {
      setLoading(true);
      setError(false);
      try {
        const params = new URLSearchParams({ q: query, limit: "50" });
        if (subsOnly) params.set("subscribed", "true");
        if (from) params.set("first_entry_from", from);
        if (to) params.set("first_entry_to", to);
        const res = await fetch(`${BASE_URL}/admin/users?${params.toString()}`, {
          headers: adminAuthHeaders(),
        });
        if (res.status === 401 || res.status === 403) {
          router.replace("/admin/login");
          return;
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.success === false) {
          setError(true);
          return;
        }
        setUsers((json.data ?? []) as UserListItem[]);
      } catch {
        setError(true);
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  // Debounced fetch on q / toggle change (and initial load).
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => load(q, subscribed, entryFrom, entryTo), 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [q, subscribed, entryFrom, entryTo, load]);

  return (
    <div className="min-h-full bg-gray-50">
      <header className="flex items-center justify-between border-b border-gray-200 bg-white px-6 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          <a href="/admin" className="text-sm text-gray-400 hover:text-gray-600 transition">← ადმინი</a>
          <h1 className="text-lg font-bold text-[#23261F]">მომხმარებლები</h1>
        </div>
        <a
          href="/admin/premium"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#23261F] text-white text-sm hover:opacity-80 transition"
        >
          პრემიუმის მართვა →
        </a>
      </header>

      <div className="mx-auto max-w-4xl px-4 py-8 flex flex-col gap-4">
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ძებნა სახელით ან ნომრით..."
          className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition-colors focus:border-[#3E7A56] focus:ring-2 focus:ring-[#3E7A56]/10"
        />

        {/* Subscribed / all toggle */}
        <div className="inline-flex self-start rounded-xl border border-gray-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setSubscribed(true)}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium transition-colors ${
              subscribed ? "bg-[#23261F] text-white" : "text-gray-500 hover:text-gray-700"
            }`}
          >
            გამომწერები
          </button>
          <button
            type="button"
            onClick={() => setSubscribed(false)}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium transition-colors ${
              !subscribed ? "bg-[#23261F] text-white" : "text-gray-500 hover:text-gray-700"
            }`}
          >
            ყველა
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
          <span>Netai-ში პირველად შემოვიდა (თბილისის დროით):</span>
          <input
            type="date"
            value={entryFrom}
            onChange={(e) => setEntryFrom(e.target.value)}
            aria-label="დან"
            className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-base"
          />
          <span>—</span>
          <input
            type="date"
            value={entryTo}
            onChange={(e) => setEntryTo(e.target.value)}
            aria-label="მდე"
            className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-base"
          />
          {(entryFrom || entryTo) && (
            <button
              type="button"
              onClick={() => { setEntryFrom(""); setEntryTo(""); }}
              className="rounded-lg px-2 py-1 text-xs text-gray-400 hover:text-gray-700"
            >
              გასუფთავება
            </button>
          )}
        </div>

        {loading ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-16 w-full animate-pulse rounded-xl bg-white" />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-10 flex flex-col items-center gap-4 text-center">
            <p className="text-sm text-gray-500">მონაცემების ჩატვირთვა ვერ მოხერხდა</p>
            <button
              type="button"
              onClick={() => load(q, subscribed, entryFrom, entryTo)}
              className="rounded-xl bg-[#23261F] px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
            >
              ხელახლა ცდა
            </button>
          </div>
        ) : !users || users.length === 0 ? (
          <p className="py-12 text-center text-sm text-gray-400">
            {entryFrom || entryTo
              ? "ამ დღეებში Netai-ში პირველად არავინ შემოსულა"
              : subscribed ? "გამომწერი ჯერ არ არის" : "მომხმარებელი ვერ მოიძებნა"}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {users.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => router.push(`/admin/users/${u.id}`)}
                className="flex items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white px-4 py-3 text-left transition-colors hover:bg-gray-50"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-[#23261F]">{u.name ?? "—"}</p>
                  <p className="mt-0.5 truncate text-xs text-gray-400">
                    {u.phones[0] ?? "—"}
                    {u.city ? ` · ${u.city}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <SubBadge status={u.subscriptionStatus} />
                  <span className="text-xs text-gray-400">
                    {u.contactsCount} კონტაქტი · {fmtRelative(u.lastActiveAt)}
                  </span>
                  <span className="text-[11px] text-gray-400">
                    Netai-ში პირველად: {u.netaiFirstEntryAt ? fmtTbilisi(u.netaiFirstEntryAt) : "ჯერ არ შემოსულა"}
                  </span>
                  <span className="text-[11px] text-gray-300">ანგარიში შეიქმნა: {fmtTbilisi(u.createdAt)}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
