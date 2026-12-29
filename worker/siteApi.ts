// Only public community routes and the session handshake use the central
// website API. No app cookies or identity headers reach game providers.
const sessionName = "__Host-ggstarrail_session";
const sessionPattern =
  /(?:^|;\s*)__Host-ggstarrail_session=([A-Za-z0-9_-]{43})(?:;|$)/;
function failure(status: number) {
  return Response.json(
    { error: status === 403 ? "ORIGIN_NOT_ALLOWED" : "SITE_API_UNAVAILABLE" },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}
export async function handleSiteApi(
  request: Request,
  url: URL,
  service?: Pick<Fetcher, "fetch">
): Promise<Response | null> {
  const path = url.pathname;
  const exchange = path === "/api/auth/session";
  const logout = path === "/api/auth/logout";
  const list =
    path === "/api/feedback/v1/submissions" ||
    /^\/api\/community\/v1\/characters\/[A-Za-z0-9_-]+\/comments$/.test(path);
  const action =
    /^\/api\/feedback\/v1\/submissions\/[A-Za-z0-9_-]{1,100}\/(visibility|vote)$/.test(
      path
    );
  if (!exchange && !logout && !list && !action) return null;
  const origin = request.headers.get("Origin");
  if (
    (origin && origin !== url.origin) ||
    request.headers.get("Sec-Fetch-Site") === "cross-site"
  )
    return failure(403);
  const write = request.method === "POST";
  if (!write && (!list || request.method !== "GET")) return failure(405);
  if (write && origin !== url.origin) return failure(403);
  const headers = new Headers({ Accept: "application/json" });
  const session = sessionPattern.exec(request.headers.get("Cookie") ?? "")?.[1];
  const expected = request.headers.get("X-Expected-User");
  if (exchange) {
    const auth = request.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) return failure(401);
    headers.set("Authorization", auth);
  } else if (!logout) {
    if (
      write &&
      !request.headers.get("Content-Type")?.startsWith("application/json")
    )
      return failure(415);
    if (write) headers.set("Content-Type", "application/json");
    if (write || expected) {
      if (!session || !expected) return failure(401);
      headers.set("X-Expected-User", expected);
    }
  }
  if (session && (exchange || logout || expected))
    headers.set("Cookie", `ggartifact_session=${session}`);
  const target = new URL("https://ggartifact.com");
  target.pathname = path;
  if (list) {
    target.searchParams.set("game", "HSR");
    const cursor = url.searchParams.get("cursor");
    if (cursor) target.searchParams.set("cursor", cursor);
  }
  const output = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (logout)
    output.set(
      "Set-Cookie",
      `${sessionName}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
    );
  try {
    if (!service) throw new Error("Website service unavailable");
    const upstream = await service.fetch(target.href, {
      method: request.method,
      headers,
      body: write && !exchange && !logout ? request.body : undefined,
      redirect: "manual",
    });
    if (upstream.status >= 300 && upstream.status < 400)
      throw new Error("Unexpected redirect");
    if (exchange && upstream.ok) {
      const cookie = upstream.headers.get("Set-Cookie") ?? "";
      const value = /^ggartifact_session=([A-Za-z0-9_-]{43});/.exec(
        cookie
      )?.[1];
      const maxAge = /;\s*Max-Age=(\d+)/i.exec(cookie)?.[1];
      if (!value || !maxAge) return failure(502);
      output.set(
        "Set-Cookie",
        sessionName +
          "=" +
          value +
          "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" +
          maxAge
      );
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: output,
    });
  } catch {
    return Response.json(
      { error: "SITE_API_UNAVAILABLE" },
      { status: 502, headers: output }
    );
  }
}
