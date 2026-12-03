// MockRepos: added. The page lives at /free/request, as on the live site, so
// its own links ("Send another request" -> /free/request) work unchanged.
// The root redirects there.
import { redirect } from "@sveltejs/kit";

export const load = () => {
  throw redirect(307, "/free/request");
};
