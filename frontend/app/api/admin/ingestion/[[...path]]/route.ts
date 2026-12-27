import { NextRequest } from "next/server";
import { revalidateTag } from "next/cache";
import { forwardToAdmin } from "@/lib/admin-proxy";

type Ctx = { params: Promise<{ path?: string[] }> };

const forward = async (request: NextRequest, { params }: Ctx) => forwardToAdmin(request, "ingestion", (await params).path);

export const GET = forward;
export async function POST(request: NextRequest, { params }: Ctx) {
  const { path } = await params;
  const response = await forwardToAdmin(request, "ingestion", path);
  if (response.ok && path?.length === 1 && path[0] === "sync") {
    revalidateTag("home-radar");
  }
  return response;
}
