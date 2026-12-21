"use server";

import { redirect } from "next/navigation";
import { loginRequestSchema } from "@mini-langfuse/shared/api";
import { api, ApiError } from "@/lib/api";
import { clearSessionCookie, setSessionCookie } from "@/lib/session";

export type LoginState = { error?: string };

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = loginRequestSchema.safeParse({
    email: form.get("email"),
    password: form.get("password"),
  });
  if (!parsed.success) return { error: "Enter your email and password." };

  let session;
  try {
    session = await api.login(parsed.data.email, parsed.data.password);
  } catch (err) {
    if (err instanceof ApiError && err.status === 429) {
      return { error: "Too many failed attempts. Try again in a few minutes." };
    }
    return { error: err instanceof Error ? err.message : "Login failed." };
  }
  if (!session) return { error: "Wrong email or password." };

  await setSessionCookie(session.token, session.expiresAt);
  redirect("/");
}

export async function logoutAction() {
  await clearSessionCookie();
  redirect("/login");
}
