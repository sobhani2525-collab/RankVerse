import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  document.querySelector('script[src*="googletagmanager"]')?.remove();
  window.history.replaceState(null, "", "/");
});

it("gates the tag on consent, deduplicates page views and sanitizes navigation data", async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", "G-6NWFR3VKQP");
  const { campaignQuery, syncAnalytics, trackAnalytics } = await import("../lib/ga4");
  const tag = vi.fn();
  vi.stubGlobal("gtag", tag);
  window.history.replaceState(null, "", "/?utm_source=instagram&utm_medium=social&utm_campaign=bio&email=name%40example.com&utm_term=name%40example.com");
  const campaign = campaignQuery(location.search);
  expect(campaign).toBe("utm_source=instagram&utm_medium=social&utm_campaign=bio");

  syncAnalytics("declined", "/", campaign);
  trackAnalytics("sign_up", { method: "email" });
  expect(tag).not.toHaveBeenCalled();
  expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();

  syncAnalytics("accepted", "/", campaign);
  syncAnalytics("accepted", "/", campaign);
  window.history.replaceState(null, "", "/?q=a-private-search");
  syncAnalytics("accepted", "/", campaign);
  trackAnalytics("sign_up", { method: "email" });
  window.history.pushState(null, "", "/lists/private-user-title");
  syncAnalytics("accepted", location.pathname, campaign);
  window.history.pushState(null, "", "/lists/another-title");
  syncAnalytics("accepted", location.pathname, campaign);
  window.history.pushState(null, "", "/reset-password?token=private-token");
  syncAnalytics("accepted", location.pathname, campaign);
  trackAnalytics("list_create");
  syncAnalytics("declined", location.pathname, campaign);

  const events = tag.mock.calls.filter(([kind]) => kind === "event");
  expect(events.map(([, event]) => event)).toEqual(["page_view", "sign_up", "page_view", "page_view"]);
  expect(events[0][2]).toMatchObject({ page_location: location.origin + "/?" + campaign });
  expect(events[2][2]).toMatchObject({ page_location: location.origin + "/lists/detail" });
  expect(JSON.stringify(tag.mock.calls)).not.toMatch(/private-|another-title|example\.com/);
  expect(tag).toHaveBeenLastCalledWith("consent", "update", expect.objectContaining({ analytics_storage: "denied" }));
});

it.each([
  ["development", "", "gtm.js?id=GTM-WWQDDDL8"],
  ["production", "", "gtag/js?id=G-6NWFR3VKQP"],
  ["production", "GTM-WWQDDDL8", "gtm.js?id=GTM-WWQDDDL8"],
] as const)("selects the expected loader in %s with container %j", async (environment, configuredId, loader) => {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", environment);
  vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", "G-6NWFR3VKQP");
  vi.stubEnv("NEXT_PUBLIC_GA_CONTAINER_ID", configuredId);
  vi.stubEnv("NEXT_PUBLIC_GA_PREVIEW_CONTAINER_ID", "GTM-WWQDDDL8");
  const { syncAnalytics } = await import("../lib/ga4");
  const tag = vi.fn();
  vi.stubGlobal("gtag", tag);
  const campaign = "utm_source=instagram&utm_medium=social&utm_campaign=bio";

  syncAnalytics("declined", "/", campaign);
  expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();
  syncAnalytics("accepted", "/", campaign);
  syncAnalytics("accepted", "/", campaign);
  window.history.pushState(null, "", "/lists?email=private");
  syncAnalytics("accepted", location.pathname, campaign);

  expect(document.querySelector<HTMLScriptElement>('script[src*="googletagmanager"]')?.src)
    .toBe(`https://www.googletagmanager.com/${loader}`);
  const views = tag.mock.calls.filter(([command, name]) => command === "event" && name === "page_view");
  expect(views.map(([, , data]) => data)).toMatchObject([
    { send_to: "G-6NWFR3VKQP", page_location: `${location.origin}/?${campaign}` },
    { send_to: "G-6NWFR3VKQP", page_location: `${location.origin}/lists` },
  ]);
  if (loader.startsWith("gtm.js")) {
    expect(tag).toHaveBeenCalledWith("set", expect.objectContaining({ send_page_view: false }));
  }
});

it("reports title views and provider clicks by entity ID after consent", async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", "G-6NWFR3VKQP");
  const { syncAnalytics, trackAnalytics } = await import("../lib/ga4");
  const tag = vi.fn();
  vi.stubGlobal("gtag", tag);
  window.history.replaceState(null, "", "/tv-series/example-title");
  const main = document.createElement("main");
  main.dataset.analyticsTitleId = "series-id";
  document.body.append(main);
  const click = { entity_id: "series-id", entity_type: "tv_series", provider: "filimo" } as const;

  try {
    syncAnalytics("declined", location.pathname, "");
    trackAnalytics("watch_provider_click", click);
    expect(tag).not.toHaveBeenCalled();
    syncAnalytics("accepted", location.pathname, "");
    trackAnalytics("watch_provider_click", click);
    expect(tag).toHaveBeenCalledWith("event", "page_view", expect.objectContaining({
      page_location: location.origin + "/tv-series/detail",
      entity_id: "series-id",
    }));
    expect(tag).toHaveBeenCalledWith("event", "watch_provider_click", {
      ...click, send_to: "G-6NWFR3VKQP",
    });
  } finally {
    main.remove();
  }
});

it("uses cookieless page views without granting consent or emitting detailed events", async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", "G-6NWFR3VKQP");
  vi.stubEnv("NEXT_PUBLIC_GA_CONTAINER_ID", "GTM-WWQDDDL8");
  const { syncAnalytics, trackAnalytics, consentKey } = await import("../lib/ga4");
  const tag = vi.fn();
  vi.stubGlobal("gtag", tag);
  localStorage.removeItem(consentKey);
  window.history.replaceState(null, "", "/movies/example-title?email=private");
  const main = document.createElement("main");
  main.dataset.analyticsTitleId = "movie-id";
  document.body.append(main);
  try {
    syncAnalytics(null, location.pathname, "utm_source=instagram");
    syncAnalytics(null, location.pathname, "utm_source=instagram");
    trackAnalytics("watch_provider_click", { entity_id: "movie-id", entity_type: "movie", provider: "test" });
    expect(tag.mock.calls[0]).toEqual(["consent", "default", {
      analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
    }]);
    expect(tag.mock.calls.filter(([command]) => command === "event")).toHaveLength(1);
    expect(JSON.stringify(tag.mock.calls)).not.toMatch(/granted|movie-id|example-title|email=private/);
    expect(localStorage.getItem(consentKey)).toBeNull();
    expect(document.querySelector<HTMLScriptElement>('script[src*="googletagmanager"]')?.src)
      .toBe("https://www.googletagmanager.com/gtag/js?id=G-6NWFR3VKQP");
    syncAnalytics("accepted", location.pathname, "");
    expect(tag).toHaveBeenLastCalledWith("consent", "update", expect.objectContaining({ analytics_storage: "granted" }));
    expect(tag.mock.calls.filter(([command, event]) => command === "event" && event === "page_view")).toHaveLength(1);
    trackAnalytics("sign_up", { method: "email" });
    expect(tag).toHaveBeenLastCalledWith("event", "sign_up", expect.any(Object));
    syncAnalytics("declined", location.pathname, "");
    expect(tag).toHaveBeenLastCalledWith("consent", "update", expect.objectContaining({ analytics_storage: "denied" }));
    const count = tag.mock.calls.length;
    trackAnalytics("sign_up", { method: "email" });
    syncAnalytics("declined", "/lists", "");
    expect(tag.mock.calls).toHaveLength(count);
    expect(window["ga-disable-G-6NWFR3VKQP"]).toBe(true);
    expect(document.querySelectorAll('script[src*="googletagmanager"]')).toHaveLength(1);
  } finally { main.remove(); }
});

it.each([{ doNotTrack: "1" }, { globalPrivacyControl: true }])("honors browser opt-out %j even if accepted", async (privacy) => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", "G-6NWFR3VKQP");
  vi.stubGlobal("navigator", privacy);
  const { syncAnalytics } = await import("../lib/ga4");
  const tag = vi.fn();
  vi.stubGlobal("gtag", tag);
  syncAnalytics(null, "/", "");
  syncAnalytics("accepted", "/", "");
  expect(tag).not.toHaveBeenCalled();
  expect(document.querySelector('script[src*="googletagmanager"]')).toBeNull();
});
