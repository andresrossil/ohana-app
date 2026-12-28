import { createRemoteJWKSet, jwtVerify } from "npm:jose@6.1.3";

const issuer = "https://token.actions.githubusercontent.com";
const audience = "ohana-web-catalog-sync";
const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"));
const workflow = "andresrossil/ohana-web/.github/workflows/pages-demo.yml@refs/heads/main";
const company = "a660e7dc-bdc5-4f7c-a9bb-02946ef3fe70";

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return new Response(null, { status: 401 });
  let claims;
  try {
    claims = (await jwtVerify(token, keys, { issuer, audience, algorithms: ["RS256"], requiredClaims: ["exp", "iat"] })).payload;
  } catch {
    return new Response(null, { status: 401 });
  }
  if (claims.repository_id !== "1499247557" || claims.workflow_ref !== workflow ||
      claims.ref !== "refs/heads/main" || claims.sub !== "repo:andresrossil/ohana-web:environment:github-pages" ||
      !["push","schedule","workflow_dispatch"].includes(String(claims.event_name))) {
    return new Response(null, { status: 403 });
  }
  const action = (await request.json().catch(() => null))?.action;
  if (!["claim","complete","fail"].includes(action)) return new Response(null, { status: 400 });
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) return new Response(null, { status: 503 });
  const response = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/web_catalog_sync_worker", {
    method: "POST",
    headers: { apikey:key, Authorization:`Bearer ${key}`, "Content-Type":"application/json" },
    body: JSON.stringify({ p_company: company, p_action: action,
      p_run: `${claims.run_id}:${claims.run_attempt}`, p_force: claims.event_name !== "schedule" }),
  });
  if (!response.ok) return new Response(null, { status: 502 });
  return Response.json(await response.json());
});
