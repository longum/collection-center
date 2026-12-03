import { handle } from "@/lib/server/routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function route(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return handle(request, path);
}
export const GET = route;
export const POST = route;
export const PATCH = route;
