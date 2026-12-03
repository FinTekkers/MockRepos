// MockRepos: added. The live /free is the data explorer, which this project
// does not include; the confirmation's "Back to the free data explorer" link
// lands back on the form instead of a 404.
import { redirect } from "@sveltejs/kit";

export const load = () => {
  throw redirect(307, "/free/request");
};
