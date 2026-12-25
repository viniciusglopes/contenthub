/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash, randomBytes } from "node:crypto";
import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";

// SIMULADOR DO GOOGLE (OAuth, YouTube Data/Analytics e upload retomável) para testes e demo local.
// Fica fora de src/: não entra no build. O app só fala com ele fora de produção (GOOGLE_FAKE_URL).

export const FAKE_CLIENT = { clientId: "123456789012-simuladorsimuladorsimulador.apps.googleusercontent.com", clientSecret: "SIMULADO-segredo-de-teste-0001" };
export const ALL_SCOPES = ["youtube.readonly", "yt-analytics.readonly", "youtube.upload"].map((s) => `https://www.googleapis.com/auth/${s}`);

export interface FakeChannel { id: string; title: string; handle: string; subs: number; views: number; videos: { id: string; title: string; privacy: string; publishedAt: string; views: number; meta?: any }[] }
interface Grant { channel: FakeChannel | null; scopes: string[]; refresh: string; revoked: boolean }

export async function googleFake(redirectUri: string, port = 0) {
  const codes = new Map<string, { challenge: string; grant: Grant; noRefresh: boolean; expiresIn?: number }>();
  const access = new Map<string, { grant: Grant; dead: boolean }>();
  const grants: Grant[] = [];
  const sessions = new Map<string, { total: number; got: number; hash: any; meta: any; channel: FakeChannel; query: URLSearchParams; video?: any; dead?: boolean }>();
  const f = {
    url: "", calls: [] as string[], revoked: 0, refreshes: 0, sessions,
    /** falhas que o teste liga */
    tokenError: "", revokeFails: false, dataError: "", analyticsError: "", uploadError: "",
    /** próximos N pedaços: grava e responde 503 */ chunkFails: 0,
    /** o último pedaço cria o vídeo, mas a resposta se perde */ loseFinal: false,
    /** atraso por pedaço (demo) */ slowMs: 0,
    /** videos.update (ES-0369): recusa, ou finge que aceitou mas deixa o publishAt */ updateError: "", keepPublishAt: false, updates: [] as any[],
    channels: {
      pessoal: { id: "UCsimuladoPessoal000000001", title: "Histórias de Exemplo", handle: "@historiasdeexemplo", subs: 0, views: 0, videos: [] } as FakeChannel,
      marca: { id: "UCsimuladoMarca00000000002", title: "Marca Exemplo", handle: "@marcaexemplo", subs: 12840, views: 913200, videos: ["A ponte que ninguém terminou", "O trem que sumiu do mapa", "Por que esta cidade mudou de nome", "A ilha que virou cofre"].map((title, i) => ({ id: `vidMarca${i}`, title, privacy: i === 0 ? "private" : "public", publishedAt: `2026-11-${20 - i * 4}T12:00:00Z`, views: i === 0 ? 0 : 48200 - i * 9100 })) } as FakeChannel,
    },
    grant(channel: FakeChannel | null, o: { scopes?: string[]; noRefresh?: boolean; expiresIn?: number } = {}) {
      const g: Grant = { channel, scopes: o.scopes || ALL_SCOPES, refresh: `refresh-secreto-${randomBytes(8).toString("hex")}`, revoked: false };
      grants.push(g);
      return g;
    },
    /** O que o Google faria ao autorizar: devolve o link de retorno. */
    approve(authUrl: string, channel: FakeChannel | null, o: { scopes?: string[]; noRefresh?: boolean; expiresIn?: number; deny?: boolean } = {}) {
      const u = new URL(authUrl);
      const back = new URL(u.searchParams.get("redirect_uri")!);
      back.searchParams.set("state", u.searchParams.get("state")!);
      if (o.deny) back.searchParams.set("error", "access_denied");
      else {
        const code = `codigo-secreto-${randomBytes(8).toString("hex")}`;
        codes.set(code, { challenge: u.searchParams.get("code_challenge")!, grant: f.grant(channel, o), noRefresh: Boolean(o.noRefresh), expiresIn: o.expiresIn });
        back.searchParams.set("code", code);
      }
      return back.toString();
    },
    /** A pessoa removeu o acesso na conta Google. */
    revokeAll() { for (const g of grants) g.revoked = true; },
    killAccess() { for (const a of access.values()) a.dead = true; },
    expireSessions() { for (const s of sessions.values()) s.dead = true; },
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
  const send = (res: ServerResponse, status: number, body: any, headers: Record<string, string> = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...headers }); res.end(body === null ? "" : JSON.stringify(body)); };
  const fail = (res: ServerResponse, status: number, reason: string) => send(res, status, { error: { code: status, errors: [{ reason }] } });
  const read = async (req: IncomingMessage) => { const parts: Buffer[] = []; for await (const p of req) parts.push(p as Buffer); return Buffer.concat(parts); };
  const issue = (g: Grant) => { const t = `acesso-secreto-${randomBytes(8).toString("hex")}`; access.set(t, { grant: g, dead: false }); return t; };

  const server = createServer(async (req, res) => {
    const u = new URL(req.url!, "http://x");
    f.calls.push(`${req.method} ${u.pathname}`);
    const body = await read(req);
    if (u.pathname === "/auth") {
      // página neutra da demo: escolhe o que o Google responderia
      const link = (label: string, ch: FakeChannel | null, o: any = {}) => `<p><a href="${f.approve(f.url + req.url, ch, o).replace(/&/g, "&amp;")}">${label}</a></p>`;
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(`<meta name=viewport content="width=device-width"><body style="font:18px sans-serif;padding:24px"><h1>SIMULADOR LOCAL</h1>${link("canal-vazio", f.channels.pessoal)}${link("canal-marca", f.channels.marca)}${link("sem-envio", f.channels.marca, { scopes: ALL_SCOPES.slice(0, 2) })}${link("sem-canal", null)}${link("cancelar", null, { deny: true })}`);
    }
    if (u.pathname === "/foto") {
      res.writeHead(200, { "Content-Type": "image/svg+xml" });
      return res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#0f766e"/><path d="M12 46l14-20 9 12 6-8 11 16z" fill="#fef3c7"/><circle cx="45" cy="19" r="6" fill="#fbbf24"/></svg>');
    }
    if (u.pathname === "/token") {
      const b = new URLSearchParams(body.toString());
      if (f.tokenError) return send(res, f.tokenError === "503" ? 503 : 400, { error: f.tokenError });
      if (b.get("client_id") !== FAKE_CLIENT.clientId || b.get("client_secret") !== FAKE_CLIENT.clientSecret) return send(res, 401, { error: "invalid_client" });
      if (b.get("grant_type") === "refresh_token") {
        const g = grants.find((x) => x.refresh === b.get("refresh_token"));
        if (!g || g.revoked) return send(res, 400, { error: "invalid_grant" });
        f.refreshes++;
        return send(res, 200, { access_token: issue(g), expires_in: 3600, scope: g.scopes.join(" "), token_type: "Bearer" });
      }
      if (b.get("redirect_uri") !== redirectUri) return send(res, 400, { error: "redirect_uri_mismatch" });
      const c = codes.get(b.get("code") || "");
      codes.delete(b.get("code") || "");
      if (!c || createHash("sha256").update(b.get("code_verifier") || "").digest("base64url") !== c.challenge) return send(res, 400, { error: "invalid_grant" });
      return send(res, 200, { access_token: issue(c.grant), expires_in: 3600, scope: c.grant.scopes.join(" "), token_type: "Bearer", ...(c.noRefresh ? {} : { refresh_token: c.grant.refresh }), ...(c.expiresIn ? { refresh_token_expires_in: c.expiresIn } : {}) });
    }
    if (u.pathname === "/revoke") {
      if (f.revokeFails) return send(res, 503, {});
      const t = new URLSearchParams(body.toString()).get("token") || "";
      const g = grants.find((x) => x.refresh === t) || access.get(t)?.grant;
      if (!g || g.revoked) return send(res, 400, { error: "invalid_token" });
      g.revoked = true; f.revoked++;
      return send(res, 200, {});
    }
    const a = access.get((req.headers.authorization || "").replace("Bearer ", ""));
    if (!a || a.dead || a.grant.revoked) return fail(res, 401, "authError");
    const ch = a.grant.channel;
    if (u.pathname.startsWith("/youtube/v3/") && f.dataError) return fail(res, 403, f.dataError);
    if (u.pathname === "/youtube/v3/channels") return send(res, 200, ch ? { items: [{ id: ch.id, snippet: { title: ch.title, customUrl: ch.handle, publishedAt: "2026-01-02T00:00:00Z", thumbnails: { medium: { url: `${f.url}/foto` } } }, statistics: { subscriberCount: String(ch.subs), viewCount: String(ch.views), videoCount: String(ch.videos.filter((v) => v.privacy === "public").length) }, contentDetails: { relatedPlaylists: { uploads: `UU${ch.id.slice(2)}` } } }] } : {});
    if (u.pathname === "/youtube/v3/playlistItems") return ch!.videos.length ? send(res, 200, { items: ch!.videos.map((v) => ({ contentDetails: { videoId: v.id } })) }) : fail(res, 404, "playlistNotFound");
    if (u.pathname === "/youtube/v3/videos" && req.method === "PUT") {
      // videos.update part=status: precisa de youtube/force-ssl; o status mandado SUBSTITUI o anterior
      if (!a.grant.scopes.some((x) => /auth\/youtube(\.force-ssl)?$/.test(x))) return fail(res, 403, "insufficientPermissions");
      if (f.updateError) return fail(res, 400, f.updateError);
      const b = JSON.parse(body.toString());
      const v = ch!.videos.find((x) => x.id === b.id);
      if (!v) return fail(res, 404, "videoNotFound");
      f.updates.push(b);
      v.privacy = b.status.privacyStatus;
      v.meta = { ...(v.meta || {}), status: f.keepPublishAt ? { ...b.status, publishAt: v.meta?.status?.publishAt } : b.status };
      return send(res, 200, { id: v.id, status: v.meta.status });
    }
    if (u.pathname === "/youtube/v3/videos") return send(res, 200, { items: ch!.videos.filter((v) => u.searchParams.get("id")!.split(",").includes(v.id)).map((v) => ({ id: v.id, snippet: { title: v.title, publishedAt: v.publishedAt }, status: { privacyStatus: v.privacy, ...(v.meta?.status?.publishAt ? { publishAt: v.meta.status.publishAt } : {}) }, statistics: { viewCount: String(v.views) } })) });
    if (u.pathname === "/v2/reports") {
      if (f.analyticsError) return fail(res, 403, f.analyticsError);
      const heads = (n: string[]) => n.map((name) => ({ name }));
      const m = u.searchParams.get("metrics")!.split(",");
      if (u.searchParams.get("dimensions") === "video") return send(res, 200, { columnHeaders: heads(["video", ...m]), rows: ch!.videos.filter((v) => v.views).map((v, i) => [v.id, v.views, Math.round(v.views * 4.6), 276, 47.3 - i * 5.1]) });
      return send(res, 200, { columnHeaders: heads(m), rows: [[61200, 281520, 276, 43.8, 1310, 84]] });
    }
    if (u.pathname === "/upload/youtube/v3/videos") {
      if (!a.grant.scopes.includes(ALL_SCOPES[2])) return fail(res, 403, "insufficientPermissions");
      if (f.uploadError) return fail(res, 400, f.uploadError);
      const id = randomBytes(8).toString("hex");
      sessions.set(id, { total: Number(req.headers["x-upload-content-length"]), got: 0, hash: createHash("sha256"), meta: JSON.parse(body.toString()), channel: ch!, query: u.searchParams });
      return send(res, 200, null, { Location: `${f.url}/sessao-secreta/${id}` });
    }
    const s = sessions.get(u.pathname.split("/")[2]);
    if (!u.pathname.startsWith("/sessao-secreta/") || !s || s.dead) return fail(res, 404, "notFound");
    const progress = () => send(res, 308, null, s.got ? { Range: `bytes=0-${s.got - 1}` } : {});
    if (body.length) {
      const [, from, to, total] = /bytes (\d+)-(\d+)\/(\d+)/.exec(String(req.headers["content-range"]))!.map(Number);
      if (from !== s.got || to - from + 1 !== body.length || total !== s.total || (to + 1 !== total && body.length % 262144)) return fail(res, 400, "invalidContentRange");
      if (f.slowMs) await new Promise((r) => setTimeout(r, f.slowMs));
      s.hash.update(body); s.got += body.length;
      if (s.got === s.total) {
        const v = { id: `novo${randomBytes(4).toString("hex")}`, title: s.meta.snippet.title, privacy: s.meta.status?.privacyStatus || "public", publishedAt: new Date().toISOString(), views: 0, meta: s.meta };
        s.channel.videos.unshift(v); s.video = v;
        if (f.loseFinal) { f.loseFinal = false; return req.socket.destroy(); }
      } else if (f.chunkFails > 0) { f.chunkFails--; return fail(res, 503, "backendError"); }
    }
    return s.video ? send(res, 200, { id: s.video.id, snippet: { title: s.video.title }, status: { privacyStatus: s.video.privacy, ...(s.video.meta?.status?.publishAt ? { publishAt: s.video.meta.status.publishAt } : {}) } }) : progress();
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  f.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return f;
}
