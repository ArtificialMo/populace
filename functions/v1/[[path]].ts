interface Env {
  CONTRIBUTOR: Fetcher;
}

export const onRequest: PagesFunction<Env> = ({ request, env }) => env.CONTRIBUTOR.fetch(request);
