import { NextResponse } from "next/server";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";
const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(code)) {
    return new NextResponse("لینک پیدا نشد", { status: 404, headers: HEADERS });
  }
  try {
    const upstream = await fetch(API_BASE + "/short-links/" + encodeURIComponent(code), {
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(8000),
    });
    if (upstream.status === 404) return new NextResponse("لینک پیدا نشد یا غیرفعال است", { status: 404, headers: HEADERS });
    if (upstream.status !== 302) throw new Error("Unexpected short-link response");
    const location = upstream.headers.get("location");
    if (!location) throw new Error("Missing destination");
    const target = new URL(location);
    if (target.origin !== "https://cinemagozin.ir" || target.username || target.password ||
        /^\/(?:s|admin|api)(?:\/|$)/i.test(decodeURIComponent(target.pathname))) {
      throw new Error("Invalid destination");
    }
    return new NextResponse(null, { status: 302, headers: { ...HEADERS, Location: target.href } });
  } catch {
    return new NextResponse("لینک موقتاً در دسترس نیست", { status: 503, headers: HEADERS });
  }
}
