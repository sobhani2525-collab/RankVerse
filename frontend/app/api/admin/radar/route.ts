import { revalidateTag } from "next/cache";
import type { NextRequest } from "next/server";
import { forwardToAdmin } from "@/lib/admin-proxy";

export function GET(request: NextRequest) {
  return forwardToAdmin(request, "radar", undefined);
}

export async function PUT(request: NextRequest) {
  const response = await forwardToAdmin(request, "radar", undefined);
  if (response.ok) revalidateTag("home-radar");
  return response;
}
