const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;

export function parseGraphLink(value: string | null): string[] | null {
  const slugs = value?.split(",") ?? [];
  if (slugs.length !== 3 || new Set(slugs).size !== 3 || !slugs.every((slug) => SLUG.test(slug))) {
    return null;
  }
  return slugs;
}

export function graphLink(origin: string, slugs: readonly string[]): string {
  const url = new URL("/", origin);
  url.searchParams.set("graph", slugs.join(","));
  url.hash = "universe";
  return url.href;
}
