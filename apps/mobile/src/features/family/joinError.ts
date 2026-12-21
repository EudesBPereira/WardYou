import { ApiError } from "@/services/api/client";

/** Which text explains a failed "join family". "Invalid code" for everything
 *  told a member of the family, or someone without internet, that the invite
 *  was bad. */
export function joinErrorKey(error: unknown): string {
  if (!(error instanceof ApiError) || error.status >= 500) return "common.genericError";
  return error.status === 409 ? "family.join.already" : "family.join.invalid";
}
