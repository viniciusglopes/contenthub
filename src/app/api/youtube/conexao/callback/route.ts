import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { SESSION_COOKIE } from "@/lib/auth";
import { OAUTH_COOKIE, finishConnect } from "@/lib/google/connection";

// Volta do Google. No link de retorno à tela vai só um código de resultado (RETURN_MESSAGES).
export const GET = route("org", async ({ org, session, req }) => {
  const q = req.nextUrl.searchParams;
  let out = { result: "dono", project: "" };
  if (session!.canManage) {
    try {
      out = await finishConnect(
        { org, userId: session!.userId, name: session!.user?.name || "", session: req.cookies.get(SESSION_COOKIE)?.value || "" },
        { state: q.get("state"), code: q.get("code"), error: q.get("error") },
        req.cookies.get(OAUTH_COOKIE)?.value
      );
    } catch (e) {
      console.error("[youtube] volta do Google:", e instanceof Error ? e.name : "erro");
      out = { result: "falhou", project: "" };
    }
  }
  const url = new URL(`${(process.env.APP_URL || req.nextUrl.origin).replace(/\/+$/, "")}/`);
  for (const [k, v] of Object.entries({ view: "youtube", aba: "conexao", project: out.project, yt: out.result })) if (v) url.searchParams.set(k, v);
  const res = NextResponse.redirect(url);
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(OAUTH_COOKIE, "", { httpOnly: true, path: "/api/youtube/conexao", maxAge: 0 });
  return res;
});
