"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { getMyPredictedPicks, savePickFeedback, undoPickFeedback, type PickFeedback } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFavorites } from "@/contexts/FavoritesContext";
import type { PredictedPick } from "@/lib/types";

const HomePicksContext = createContext<{
  picks: PredictedPick[] | null;
  submitFeedback: (entityId: string, action: PickFeedback) => Promise<(() => Promise<void>) | null>;
} | null>(null);
const subscribeToHydration = () => () => {};

export function useHomePicks() {
  const context = useContext(HomePicksContext);
  // The auth provider can resolve before a streamed home section hydrates.
  // Each consumer must initially match its own anonymous server markup.
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  return hydrated ? context?.picks ?? null : null;
}

export function useHomePickFeedback() {
  return useContext(HomePicksContext)?.submitFeedback;
}

export function HomePicksProvider({ children }: { children: ReactNode }) {
  const { user, loading, isAuthenticated, getToken } = useAuth();
  const { screenFavoritesRevision } = useFavorites();
  const userId = !loading && isAuthenticated ? user?.id : undefined;
  const activeUserId = useRef(userId);
  activeUserId.current = userId;
  const [result, setResult] = useState<{ userId: string; picks: PredictedPick[] } | null>(null);
  const [feedbackRevision, setFeedbackRevision] = useState(0);

  useEffect(() => {
    const token = getToken();
    if (!userId || !token) {
      setResult(null);
      return;
    }
    let current = true;
    getMyPredictedPicks(token, 5)
      .then((picks) => { if (current) setResult({ userId, picks }); })
      .catch(() => { if (current) setResult((previous) => previous?.userId === userId ? previous : { userId, picks: [] }); });
    return () => { current = false; };
  }, [userId, getToken, screenFavoritesRevision, feedbackRevision]);

  async function submitFeedback(entityId: string, action: PickFeedback) {
    const token = getToken();
    if (!token || !userId) throw new Error("Missing session");
    const { undo_id } = await savePickFeedback(token, entityId, action);
    setResult((previous) => previous && previous.userId === userId
      ? { userId, picks: previous.picks.filter(({ entity }) => entity.id !== entityId) }
      : previous);
    setFeedbackRevision((revision) => revision + 1);
    if (!undo_id) return null;
    return async () => {
      const currentToken = getToken();
      if (!currentToken || activeUserId.current !== userId) throw new Error("Session changed");
      await undoPickFeedback(currentToken, entityId, action, undo_id);
      setFeedbackRevision((revision) => revision + 1);
    };
  }

  return (
    <HomePicksContext.Provider value={{ picks: result?.userId === userId ? result?.picks ?? null : null, submitFeedback }}>
      {children}
    </HomePicksContext.Provider>
  );
}
