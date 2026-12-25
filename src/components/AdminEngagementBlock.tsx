"use client";

import { fmtMinutes, fmtTbilisi } from "@/lib/date";

// Lika, 23 Dec: on any day, who came into Netai and when, what they wrote,
// what they got back, and where it stopped. Everything here is counted from
// the person's side: a line Netai wrote on their account is not them coming
// in. All times are Tbilisi times. The block is the server's `engagement`;
// absent means the server could not read it, which the page's own
// diagnostics then name, so absent is never drawn as zeros.

export type Engagement = {
  presence: { firstEntryAt: string | null; lastActivityAt: string | null; allyLastLoginAt: string | null };
  messages: { userMessages: number; assistantMessages: number; unanswered: number };
  sessions: {
    total: number;
    totalMinutes: number;
    idleMinutes: number;
    recent: { startedAt: string; endedAt: string; minutes: number; userMessages: number; assistantMessages: number }[];
  };
  threads: {
    threadId: number;
    title: string | null;
    type: string | null;
    startedAt: string;
    endedAt: string;
    minutes: number;
    userMessages: number;
    assistantMessages: number;
  }[];
  registration: { complete: boolean; steps: Record<string, boolean>; ownContacts: number };
  uploads: { at: string; source: string; requested: number; imported: number; skipped: number; inProgress: boolean }[];
  uploadLinks: { createdAt: string; usedAt: string | null; expiresAt: string }[];
};

const STEP_LABELS: [string, string][] = [
  ["account", "ანგარიში"],
  ["phone", "ნომერი"],
  ["name", "სახელი"],
  ["subscription", "გამოწერა"],
  ["contacts", "კონტაქტები"],
  ["first_message", "პირველი მესიჯი"],
];

const SOURCE_LABELS: Record<string, string> = {
  vcf_import: "ფაილი ან ბმული",
  app_import: "ტელეფონის წიგნიდან",
};

export default function AdminEngagementBlock({ e }: { e: Engagement }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-gray-500">Netai-ში აქტივობა (თბილისის დროით)</h2>
      <Presence p={e.presence} />
      <Registration r={e.registration} />
      <Messages m={e.messages} />
      <Uploads uploads={e.uploads} links={e.uploadLinks} />
      <Sessions s={e.sessions} />
      <Threads threads={e.threads} />
    </section>
  );
}

function Presence({ p }: { p: Engagement["presence"] }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <Fact label="Netai-ში პირველად" value={p.firstEntryAt ? fmtTbilisi(p.firstEntryAt) : "ჯერ არ შემოსულა"} />
      <Fact label="ბოლო აქტივობა Netai-ში" value={fmtTbilisi(p.lastActivityAt)} />
      <Fact label="ბოლოს ძველ Ally აპში" value={fmtTbilisi(p.allyLastLoginAt)} />
    </div>
  );
}

function Registration({ r }: { r: Engagement["registration"] }) {
  return (
    <Sub title="რეგისტრაცია">
      <p className={`mb-2 text-sm font-semibold ${r.complete ? "text-green-700" : "text-amber-700"}`}>
        {r.complete ? "დასრულებულია" : "არ არის დასრულებული"}
      </p>
      <div className="flex flex-wrap gap-2">
        {STEP_LABELS.map(([key, label]) => (
          <span
            key={key}
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.steps[key] ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-400"}`}
          >
            {r.steps[key] ? "✓" : "✗"} {label}
          </span>
        ))}
      </div>
      <p className="mt-2 text-xs text-gray-500">
        დასრულებულია, როცა არის ნომერი, სახელი და მოქმედი გამოწერა. საკუთარი კონტაქტები: {r.ownContacts}
      </p>
    </Sub>
  );
}

function Messages({ m }: { m: Engagement["messages"] }) {
  return (
    <Sub title="მესიჯები">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Fact label="მომხმარებელმა დაწერა" value={String(m.userMessages)} />
        <Fact label="Netai-მ დაწერა" value={String(m.assistantMessages)} />
        <Fact label="უპასუხოდ დარჩა" value={String(m.unanswered)} warn={m.unanswered > 0} />
      </div>
      <p className="mt-2 text-xs text-gray-500">
        უპასუხოა მომხმარებლის მესიჯი, რომლის შემდეგ იმავე საუბარში Netai-ს აღარაფერი დაუწერია. ბოლო 10 წუთის მესიჯები არ ითვლება.
      </p>
    </Sub>
  );
}

function Uploads({ uploads, links }: { uploads: Engagement["uploads"]; links: Engagement["uploadLinks"] }) {
  return (
    <Sub title="კონტაქტების ატვირთვა">
      {uploads.length === 0 ? (
        <p className="text-sm text-gray-400">ატვირთვა არ ყოფილა</p>
      ) : (
        <Table head={["როდის", "საიდან", "გამოგზავნა", "დაემატა", "გამოტოვდა"]}>
          {uploads.map((u, i) => (
            <tr key={i} className="border-t border-gray-50">
              <Td>{fmtTbilisi(u.at)}</Td>
              <Td>{SOURCE_LABELS[u.source] ?? u.source}</Td>
              <Td>{u.requested}</Td>
              <Td>{u.inProgress ? "მიმდინარეობს" : u.imported}</Td>
              <Td>{u.skipped}</Td>
            </tr>
          ))}
        </Table>
      )}
      {links.length > 0 && (
        <div className="mt-3 flex flex-col gap-1">
          {links.map((l, i) => (
            <p key={i} className="text-xs text-gray-500">
              ბმული გაეგზავნა {fmtTbilisi(l.createdAt)} · {l.usedAt ? `გამოიყენა ${fmtTbilisi(l.usedAt)}` : "არ გამოუყენებია"}
            </p>
          ))}
        </div>
      )}
    </Sub>
  );
}

function Sessions({ s }: { s: Engagement["sessions"] }) {
  return (
    <Sub title={`სესიები: ${s.total}, ჯამში ${fmtMinutes(s.totalMinutes)}`}>
      <p className="mb-2 text-xs text-gray-500">
        სესია მთავრდება, როცა {s.idleMinutes} წუთი არც მომხმარებელი წერს და არც Netai. ნებისმიერი არხი: საიტი, WhatsApp, ChatGPT, Claude.
      </p>
      {s.recent.length === 0 ? (
        <p className="text-sm text-gray-400">სესია არ ყოფილა</p>
      ) : (
        <Table head={["დაიწყო", "დასრულდა", "ხანგრძლივობა", "მომხმარებელი", "Netai"]}>
          {s.recent.map((x, i) => (
            <tr key={i} className="border-t border-gray-50">
              <Td>{fmtTbilisi(x.startedAt)}</Td>
              <Td>{fmtTbilisi(x.endedAt)}</Td>
              <Td>{fmtMinutes(x.minutes)}</Td>
              <Td>{x.userMessages}</Td>
              <Td>{x.assistantMessages}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Sub>
  );
}

function Threads({ threads }: { threads: Engagement["threads"] }) {
  return (
    <Sub title="საუბრები, სადაც მომხმარებელმა დაწერა">
      {threads.length === 0 ? (
        <p className="text-sm text-gray-400">საუბარი არ ყოფილა</p>
      ) : (
        <Table head={["საუბარი", "დაიწყო", "ბოლო მესიჯი", "ხანგრძლივობა", "მომხმარებელი", "Netai"]}>
          {threads.map((t) => (
            <tr key={t.threadId} className="border-t border-gray-50">
              <Td>
                <span className="font-mono text-gray-400">#{t.threadId}</span> {t.title || "—"}
              </Td>
              <Td>{fmtTbilisi(t.startedAt)}</Td>
              <Td>{fmtTbilisi(t.endedAt)}</Td>
              <Td>{fmtMinutes(t.minutes)}</Td>
              <Td>{t.userMessages}</Td>
              <Td>{t.assistantMessages}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Sub>
  );
}

function Sub({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-5 border-t border-gray-100 pt-4">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h3>
      {children}
    </div>
  );
}

function Fact({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={`rounded-xl border px-4 py-3 ${warn ? "border-amber-200 bg-amber-50" : "border-gray-100 bg-gray-50"}`}>
      <p className="text-sm font-bold text-[#23261F]">{value}</p>
      <p className="mt-0.5 text-xs text-gray-500">{label}</p>
    </div>
  );
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="text-gray-400">
            {head.map((h) => (
              <th key={h} className="py-1 pr-3 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="text-gray-700">{children}</tbody>
      </table>
    </div>
  );
}

function Td({ children }: { children: React.ReactNode }) {
  return <td className="py-1.5 pr-3 align-top">{children}</td>;
}
