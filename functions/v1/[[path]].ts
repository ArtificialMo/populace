interface Env {
  CONTRIBUTOR?: Fetcher;
}

export const onRequest: PagesFunction<Env> = ({ request, env }) =>
  env.CONTRIBUTOR ? env.CONTRIBUTOR.fetch(request) : new Response("Contributor service unavailable", { status: 503 });
