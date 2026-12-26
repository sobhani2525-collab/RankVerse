"use client";
import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { useAuthGate } from "@/contexts/AuthGateContext";
import { toggleFavorite as apiToggleFavorite, getMyFavorites, saveTasteStarter } from "@/lib/api";

export interface FavoritableEntity {
  id: string;
  slug: string;
  entity_type: string;
}

interface FavoritesContextType {
  isFavorite: (entityId: string) => boolean;
  toggleFavorite: (entity: FavoritableEntity) => void;
  addStarterFavorites: (entityIds: string[]) => Promise<void>;
  screenFavoritesRevision: number;
}

const FavoritesContext = createContext<FavoritesContextType | undefined>(undefined);

/**
 * A ♥ favorite is a separate, lighter-weight signal from the 5-star
 * rating (see backend UserFavorite model) -- this context is the
 * frontend half: one fetch of the user's favorited entity ids per
 * session (not per card), plus an optimistic toggle with rollback on
 * error, same pattern as StarRating's rating submit.
 */
export function FavoritesProvider({ children }: { children: ReactNode }) {
  const { token, user, getToken } = useAuth();
  const { requireAuth } = useAuthGate();
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [screenFavoritesRevision, setScreenFavoritesRevision] = useState(0);
  const currentUserId = useRef(user?.id);
  currentUserId.current = user?.id;
  const pendingLoad = useRef<{ additions: string[] } | null>(null);

  useEffect(() => {
    if (!token) {
      setFavoriteIds(new Set());
      return;
    }
    const request = { additions: [] as string[] };
    pendingLoad.current = request;
    getMyFavorites(token)
      .then((favorites) => {
        if (pendingLoad.current === request) {
          setFavoriteIds(new Set([...favorites.map((f) => f.entity_id), ...request.additions]));
        }
      })
      .catch(() => {})
      .finally(() => { if (pendingLoad.current === request) pendingLoad.current = null; });
    return () => { pendingLoad.current = null; };
  }, [token]);

  function isFavorite(entityId: string): boolean {
    return favoriteIds.has(entityId);
  }

  async function doToggle(entity: FavoritableEntity) {
    const authToken = getToken();
    if (!authToken) return;

    const wasFavorite = favoriteIds.has(entity.id);
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (wasFavorite) next.delete(entity.id);
      else next.add(entity.id);
      return next;
    });

    try {
      await apiToggleFavorite(authToken, entity.slug, entity.entity_type);
      if (entity.entity_type === "movie" || entity.entity_type === "tv_series") {
        setScreenFavoritesRevision((revision) => revision + 1);
      }
    } catch {
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (wasFavorite) next.add(entity.id);
        else next.delete(entity.id);
        return next;
      });
    }
  }

  function toggleFavorite(entity: FavoritableEntity) {
    requireAuth(() => doToggle(entity));
  }

  async function addStarterFavorites(entityIds: string[]) {
    const authToken = getToken();
    const userId = currentUserId.current;
    if (!authToken || !userId) throw new Error("Missing session");
    const { entity_ids } = await saveTasteStarter(authToken, entityIds);
    if (currentUserId.current !== userId) throw new Error("Session ended");
    pendingLoad.current?.additions.push(...entity_ids);
    setFavoriteIds((previous) => new Set([...previous, ...entity_ids]));
    setScreenFavoritesRevision((revision) => revision + 1);
  }

  return (
    <FavoritesContext.Provider value={{ isFavorite, toggleFavorite, addStarterFavorites, screenFavoritesRevision }}>
      {children}
    </FavoritesContext.Provider>
  );
}

export function useFavorites() {
  const ctx = useContext(FavoritesContext);
  if (!ctx) throw new Error("useFavorites must be used within FavoritesProvider");
  return ctx;
}
