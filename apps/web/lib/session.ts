import "server-only";
import { cookies } from "next/headers";

/** httpOnly cookie holding the API session token. Never readable by browser JS. */
export const SESSION_COOKIE = "ml_session";
/** Last project the user opened, so `/` can send them back to it. */
export const PROJECT_COOKIE = "ml_project";

export async function getSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function setSessionCookie(token: string, expiresAt: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(expiresAt),
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}
