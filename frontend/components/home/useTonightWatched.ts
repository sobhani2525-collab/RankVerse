"use client";

import { useEffect, useMemo, useState } from "react";
import { getWatchedEntityIds, toggleWatched } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { displayTitle } from "@/lib/title";

const WATCHED_KEY = "cinemagozin:tonight-watched";
const UNDO_MS = 10_000;

type Choice = { id: string; title: string; title_fa?: string | null };

export function useTonightWatched() {
  const { user, getToken, token } = useAuth();
  const [guestWatched, setGuestWatched] = useState<string[]>([]);
  const [accountWatched, setAccountWatched] = useState<{ userId: string; ids: string[] }>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [undo, setUndo] = useState<{ choice: Choice; userId: string | undefined } | null>(null);
  const userId = user?.id;
  const savedIds = accountWatched?.userId === userId ? accountWatched?.ids : undefined;
  const watched = useMemo(() => new Set(userId ? savedIds : guestWatched), [userId, savedIds, guestWatched]);

  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(WATCHED_KEY) ?? "[]");
      if (Array.isArray(stored) && stored.length) setGuestWatched(stored.filter((id): id is string => typeof id === "string"));
    } catch {}
  }, []);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  useEffect(() => {
    if (!token || !userId) return;
    let active = true;
    getWatchedEntityIds(token).then((ids) => {
      if (active) setAccountWatched((previous) => ({
        userId,
        ids: [...new Set([...ids, ...(previous?.userId === userId ? previous.ids : [])])],
      }));
    }).catch(() => {});
    return () => { active = false; };
  }, [token, userId]);

  async function changeWatched(choice: Choice, next: boolean) {
    if (busy || (next && watched.has(choice.id))) return;
    setFeedback("");
    setUndo(null);
    function confirm(changed: boolean) {
      if (next && changed) setUndo({ choice, userId });
      setFeedback(next
        ? userId ? `«${displayTitle(choice)}» در سابقهٔ تماشا ثبت شد.` : `«${displayTitle(choice)}» از پیشنهادها کنار گذاشته شد.`
        : `علامت تماشای «${displayTitle(choice)}» برداشته شد.`);
    }
    if (!userId) {
      const ids = next ? [...guestWatched, choice.id] : guestWatched.filter((id) => id !== choice.id);
      setGuestWatched(ids);
      try { localStorage.setItem(WATCHED_KEY, JSON.stringify(ids)); } catch {}
      confirm(true);
      return;
    }
    setBusy(true);
    try {
      const authToken = getToken();
      if (!authToken) throw new Error("Missing session");
      const ids = await getWatchedEntityIds(authToken);
      const changed = ids.includes(choice.id) !== next;
      if (changed && (await toggleWatched(authToken, choice.id)).watched !== next) {
        throw new Error("Watched mark was not saved");
      }
      setAccountWatched({ userId, ids: next ? [...new Set([...ids, choice.id])] : ids.filter((id) => id !== choice.id) });
      confirm(changed);
    } catch {
      if (!next) setUndo({ choice, userId });
      setFeedback(next ? "ثبت تماشا ممکن نشد. دوباره تلاش کن." : "بازگردانی ممکن نشد. دوباره تلاش کن.");
    } finally {
      setBusy(false);
    }
  }

  return { watched, busy, feedback, undo, userId, changeWatched };
}
