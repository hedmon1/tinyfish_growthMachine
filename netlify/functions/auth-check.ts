import { checkAccess } from "../../server/auth";
import { handler, json } from "../../server/http";

/** Lets the passcode screen check a code without spending anything. */
export default handler(async (req) => {
  checkAccess(req);
  return json({ ok: true });
});
