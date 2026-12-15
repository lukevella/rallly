import * as z from "zod";
import { getLoginMethod } from "@/features/auth/data";
import { createRateLimitMiddleware } from "../rate-limit";
import { publicProcedure, router } from "../trpc";

export const auth = router({
  // A read, but a mutation so the email is posted: a query would put it in
  // the URL, and so in request logs.
  //
  // Public: it runs before sign in. It tells a caller whether an email has a
  // password, so the per-address limit is what keeps it from being an account
  // enumeration oracle. Keyed by address, not session: a caller can shed a
  // session (or never have one) but not their address.
  getLoginMethod: publicProcedure
    .input(z.object({ email: z.email() }))
    .use(createRateLimitMiddleware("get_login_method", 30, "1 m", { by: "ip" }))
    .mutation(({ input }) => getLoginMethod(input.email)),
});
