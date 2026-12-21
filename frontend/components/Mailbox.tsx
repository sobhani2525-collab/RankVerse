"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { authFetch } from "@/lib/api";

type Peer = { id: string; name: string };
type Thread = Peer & { preview: string; unread: number; last: number };
type Message = {
  id: number;
  body: string;
  mine: boolean;
  seen: boolean;
  date: string;
};
type History = { items: Message[]; blocked: boolean };
const support = { id: "support", name: "پشتیبانی سینماگزین" };
const input =
  "min-w-0 flex-1 rounded-xl border border-border bg-surface2 p-3 text-sm text-ink";

export default function Mailbox({
  initialPeer,
  admin = false,
  token = "",
}: {
  initialPeer?: Peer;
  admin?: boolean;
  token?: string;
}) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [peer, choose] = useState<Peer | undefined>(initialPeer);
  const [username, setUsername] = useState("");
  const [error, fail] = useState("");
  const [version, refresh] = useState(0);
  const [pages, setPages] = useState(1);
  const [more, setMore] = useState(false);
  const [ready, setReady] = useState(false);
  const request = useCallback(
    async <T,>(path: string, body?: object): Promise<T> => {
      const method = body ? "POST" : "GET";
      if (!admin) return authFetch<T>("/mail" + path, token, { method, body });
      const res = await fetch("/api/admin/mail" + path, {
        method,
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw Error(json.error?.message || "خطا در ارتباط با سرور");
      return json.data;
    },
    [admin, token],
  );

  useEffect(() => {
    let live = true;
    async function load() {
      const rows: Thread[] = [];
      for (let i = 0; i < pages; i++) {
        const batch = await request<Thread[]>(
          i ? "?before=" + rows[rows.length - 1].last : "",
        );
        rows.push(...batch);
        if (batch.length < 30) break;
      }
      if (live) {
        setThreads(rows);
        setReady(true);
        setMore(rows.length === pages * 30);
      }
    }
    const poll = () => load().catch((e) => live && fail(e.message));
    void poll();
    const timer = setInterval(() => {
      if (!document.hidden) void poll();
    }, 15000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [request, version, pages]);

  return (
    <main dir="rtl" className="mx-auto max-w-5xl px-3 py-8 text-ink">
      <h1 className="mb-5 text-2xl font-bold">
        {admin ? "صندوق مشترک پشتیبانی" : "پیام‌های من"}
      </h1>
      {error && (
        <button
          className="mb-3 text-red-400"
          onClick={() => {
            fail("");
            refresh((v) => v + 1);
          }}
        >
          {error} · بستن
        </button>
      )}
      <div className="grid gap-4 md:grid-cols-[19rem_minmax(0,1fr)]">
        <aside
          className={
            (peer ? "hidden md:block " : "") +
            "rounded-2xl border border-border bg-surface p-3"
          }
        >
          <form
            className="mb-3 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              fail("");
              try {
                choose(
                  await request<Peer>(
                    "/lookup?username=" +
                      encodeURIComponent(username.trim().replace(/^@/, "")),
                  ),
                );
                setUsername("");
              } catch (e) {
                fail((e as Error).message);
              }
            }}
          >
            <input
              required
              maxLength={100}
              className={input}
              placeholder="نام کاربری دقیق"
              aria-label="نام کاربری گیرنده"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <button className="text-sm text-gold">پیام جدید</button>
          </form>
          {!admin && (
            <button
              className="mb-2 p-2 text-sm text-gold"
              onClick={() => choose(support)}
            >
              ارتباط با پشتیبانی
            </button>
          )}
          <div className="max-h-[60vh] overflow-auto">
            {threads.map((t) => (
              <button
                key={t.id}
                onClick={() => choose(t)}
                className={
                  "block w-full rounded-xl p-3 text-right hover:bg-surface2 " +
                  (peer?.id === t.id ? "bg-surface2" : "")
                }
              >
                {!!t.unread && (
                  <span className="float-left rounded-full bg-gold px-2 text-xs text-black">
                    {t.unread.toLocaleString("fa")}
                  </span>
                )}
                <strong className="block truncate">
                  {t.id === "support" ? t.name : "@" + t.name}
                </strong>
                <span className="block truncate text-sm text-muted">
                  {t.preview}
                </span>
              </button>
            ))}
            {!threads.length && (
              <p className="p-3 text-sm text-muted">
                {ready ? "هنوز گفت‌وگویی ندارید." : "در حال دریافت…"}
              </p>
            )}
            {more && (
              <button onClick={() => setPages((p) => p + 1)}>
                گفت‌وگوهای بیشتر
              </button>
            )}
          </div>
        </aside>
        {peer ? (
          <Chat
            key={peer.id}
            {...{ peer, request, admin }}
            back={() => choose(undefined)}
            changed={() => refresh((v) => v + 1)}
          />
        ) : (
          <p className="hidden place-items-center rounded-2xl border border-border text-muted md:grid">
            یک گفت‌وگو را انتخاب کنید یا نام کاربری گیرنده را بنویسید.
          </p>
        )}
      </div>
    </main>
  );
}

type RequestMail = <T>(path: string, body?: object) => Promise<T>;
function Chat({
  peer,
  request,
  admin,
  back,
  changed,
}: {
  peer: Peer;
  request: RequestMail;
  admin: boolean;
  back: () => void;
  changed: () => void;
}) {
  const path = "/" + peer.id;
  const [draft, write] = useState("");
  const [items, show] = useState<Message[]>([]);
  const [blocked, block] = useState(false);
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const [version, refresh] = useState(0);
  const [pages, expand] = useState(1);
  const [more, setMore] = useState(false);
  const pane = useRef<HTMLDivElement>(null);
  const notify = useRef(changed);
  useEffect(() => {
    notify.current = changed;
  }, [changed]);
  useEffect(() => {
    let live = true;
    async function load() {
      if (document.hidden) return;
      const data = await request<History>(path);
      const rows = data.items;
      for (let i = 1; i < pages && rows.length === 50 * i; i++) {
        rows.unshift(
          ...(await request<History>(path + "?before=" + rows[0].id)).items,
        );
      }
      if (!live || document.hidden) return;
      const el = pane.current;
      const height = el?.scrollHeight || 0;
      const bottom = !el || height - el.scrollTop - el.clientHeight < 70;
      show(rows);
      block(data.blocked);
      setMore(rows.length === 50 * pages);
      requestAnimationFrame(() => {
        if (el)
          el.scrollTop = bottom
            ? el.scrollHeight
            : el.scrollTop + el.scrollHeight - height;
      });
      if (rows.some((m) => !m.mine && !m.seen)) {
        await request(path + "/read?through=" + rows[rows.length - 1].id, {});
        notify.current();
        window.dispatchEvent(new Event("mail-read"));
      }
    }
    const poll = () => load().catch((e) => live && fail(e.message));
    void poll();
    const timer = setInterval(poll, 7000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [request, path, version, pages]);

  async function act(toggle = false) {
    lock(true);
    fail("");
    try {
      if (toggle) await request(path + "/block?enabled=" + !blocked, {});
      else {
        await request(path, { body: draft.trim() });
        write("");
      }
      refresh((v) => v + 1);
      notify.current();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="flex h-[70dvh] min-w-0 flex-col rounded-2xl border border-border bg-surface p-4">
      <div className="flex items-center gap-3 border-b border-border pb-3">
        <button className="md:hidden" onClick={back}>
          بازگشت
        </button>
        <strong className="flex-1 truncate">
          {peer.id === "support" ? peer.name : "@" + peer.name}
        </strong>
        {!admin && peer.id !== "support" && (
          <button
            disabled={busy}
            className="text-xs text-muted"
            onClick={() => act(true)}
          >
            {blocked ? "رفع مسدودی" : "مسدود کردن"}
          </button>
        )}
      </div>
      {!admin && peer.id === "support" && (
        <small className="pt-2 text-muted">
          مدیران سایت به این گفت‌وگو دسترسی دارند.
        </small>
      )}
      <div
        ref={pane}
        className="flex-1 space-y-3 overflow-y-auto py-4 [overflow-anchor:none]"
      >
        {more && (
          <button
            className="block w-full text-sm text-gold"
            onClick={() => expand((p) => p + 1)}
          >
            پیام‌های قدیمی‌تر
          </button>
        )}
        {items.map((m) => (
          <article
            key={m.id}
            className={
              "w-fit max-w-[85%] rounded-2xl px-4 py-2 " +
              (m.mine ? "ml-auto bg-gold/15" : "mr-auto bg-surface2")
            }
          >
            <p dir="auto" className="whitespace-pre-wrap break-words">
              {m.body}
            </p>
            <div className="mt-1 text-[11px] text-muted">
              {new Date(m.date).toLocaleString("fa-IR", {
                dateStyle: "short",
                timeStyle: "short",
              })}
              {m.mine && (m.seen ? " · خوانده شد" : " · ارسال شد")}
            </div>
          </article>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      {blocked ? (
        <p>این کاربر مسدود است.</p>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act();
          }}
        >
          <textarea
            className={input}
            rows={2}
            placeholder="پیام خود را بنویسید…"
            aria-label="متن پیام"
            disabled={busy}
            maxLength={2000}
            value={draft}
            onChange={(e) => write(e.target.value)}
          />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={busy || !draft.trim()}
          >
            ارسال
          </button>
        </form>
      )}
    </section>
  );
}
