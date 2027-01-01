"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

interface NavItem {
  label: string;
  href: string;
  external?: boolean;
  secondary?: { label: string; href: string };
}

const NAV_ITEMS: NavItem[] = [
  { label: "داشبورد", href: "/admin/dashboard" },
  { label: "رادار سینماگُزین", href: "/admin/radar" },
  { label: "لینک مسیر گراف سینما", href: "/admin/graph-links" },
  { label: "موجودیت‌ها و روابط", href: "/admin/entities" },
  { label: "Ingestion و منابع داده", href: "/admin/ingestion" },
  { label: "الگوریتم‌ها", href: "/admin/algorithms" },
  { label: "کاربران و جامعه", href: "/admin/users" },
  { label: "فهرست‌ها و برگزیده‌ها", href: "/admin/lists" },
  { label: "نبردها و برگزیده‌ها", href: "/admin/battles" },
  { label: "نبرد روز", href: "/admin/daily-battles" },
  { label: "کجا ببینم (لینک‌ها)", href: "/admin/watch-links" },
  { label: "لینک کوتاه و UTM", href: "/admin/short-links" },
  { label: "آنالیتیکس", href: "/admin/analytics" },
  { label: "سلامت زیرساخت", href: "/admin/health" },
  { label: "SEO و کشف محتوا", href: "/admin/seo" },
  { label: "هشدارها", href: "/admin/alerts" },
  { label: "گفت‌وگوها", href: "/admin/mail" },
  { label: "پیام‌های کاربران", href: "/admin/messages" },
  { label: "Audit Log", href: "/admin/audit-log" },
];

// Sidebar badges (open alerts, new contact messages): one tiny request every
// 60s while the tab is visible, plus an instant refresh when their page changes something.
function useBadgeCount(url: string, changedEvent: string) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let timer: number | undefined;
    let cancelled = false;
    const load = async () => {
      if (document.visibilityState === "visible") {
        try {
          const res = await fetch(url, { cache: "no-store" });
          const json = await res.json();
          if (!cancelled && res.ok) setCount(json.data?.count ?? 0);
        } catch {}
      }
      if (!cancelled) timer = window.setTimeout(load, 60_000);
    };
    load();
    const refresh = () => {
      window.clearTimeout(timer);
      load();
    };
    window.addEventListener(changedEvent, refresh);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener(changedEvent, refresh);
    };
  }, [url, changedEvent]);
  return count;
}

export function AdminSidebar({
  adminEmail,
  contentStudioUrl,
}: {
  adminEmail: string;
  contentStudioUrl?: string;
}) {
  const navItems: NavItem[] = contentStudioUrl
    ? [
        NAV_ITEMS[0],
        { label: "استودیو محتوای سینماگُزین", href: contentStudioUrl, external: true },
        ...NAV_ITEMS.slice(1),
      ]
    : NAV_ITEMS;
  const pathname = usePathname();
  const router = useRouter();
  const badges: Record<string, number> = {
    "/admin/alerts": useBadgeCount("/api/admin/alerts/open-count", "admin-alerts-changed"),
    "/admin/messages": useBadgeCount("/api/admin/contact-messages/new-count", "admin-messages-changed"),
  };

  async function handleLogout() {
    await fetch("/api/admin/session", { method: "DELETE" });
    router.push("/admin/login");
    router.refresh();
  }

  return (
    <aside className="flex h-screen w-64 shrink-0 flex-col border-l border-border bg-surface">
      <div className="border-b border-border px-5 py-5">
        <p className="text-lg font-bold text-gold">CinemaGozin</p>
        <p className="text-xs text-muted">پنل مدیریت</p>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="flex flex-col gap-1">
          {navItems.map((item) => {
            if (item.external) {
              return (
                <li key={item.href}>
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-lg px-3 py-2 text-sm text-ink transition hover:bg-surface2"
                  >
                    {item.label}
                  </a>
                </li>
              );
            }
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={`block rounded-lg px-3 py-2 text-sm transition ${
                    active
                      ? "bg-gold/10 font-bold text-gold"
                      : "text-ink hover:bg-surface2"
                  }`}
                >
                  {item.label}
                  {(badges[item.href] ?? 0) > 0 && (
                    <span className="mr-2 rounded-full bg-red-500/20 px-2 py-0.5 text-xs font-bold text-red-400">
                      {badges[item.href].toLocaleString("fa-IR")}
                    </span>
                  )}
                </Link>
                {item.secondary && (
                  <Link
                    href={item.secondary.href}
                    className={`mr-3 mt-0.5 block rounded-lg px-3 py-1.5 text-xs transition ${
                      pathname === item.secondary.href
                        ? "bg-teal/10 font-bold text-teal"
                        : "text-muted hover:bg-surface2"
                    }`}
                  >
                    {item.secondary.label}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-border px-5 py-4">
        <p className="truncate text-xs text-muted" dir="ltr">{adminEmail}</p>
        <Link
          href="/admin/settings"
          className={`mt-2 block text-xs transition ${
            pathname === "/admin/settings" ? "font-bold text-teal" : "text-muted hover:text-teal"
          }`}
        >
          تنظیمات حساب
        </Link>
        <button
          onClick={handleLogout}
          className="mt-2 w-full rounded-lg border border-border px-3 py-2 text-sm text-ink transition hover:border-gold/50 hover:text-gold"
        >
          خروج
        </button>
      </div>
    </aside>
  );
}
