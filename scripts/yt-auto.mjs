#!/usr/bin/env node
// PUBLICAÇÃO AUTOMÁTICA DO YOUTUBE (ES-0369): o lado do Billy. Sem dependências (Node 22).
//
//   node scripts/yt-auto.mjs publicar --project <id> --ref mz-video02 --kind video --arquivo v.mp4 \
//        --titulo "..." --descricao-arquivo desc.txt --tags "a, b" [--data AAAA-MM-DD [--hora HH:MM] | --publishAt ISO]
//   node scripts/yt-auto.mjs publicar ... --kind short --after mz-video02 [--n 1]   (sem --n e sem --data: fila de Short)
//   node scripts/yt-auto.mjs publicar ... --kind short --relacionado Np4rca5QgVo     (Short de vídeo antigo, fila)
//   (sem --data/--publishAt o envio entra na FILA: próximo dia livre da política, ex.: longo na quinta, Shorts seg/sáb)
//   node scripts/yt-auto.mjs avisos            (só mostra as prévias/problemas pendentes; NÃO manda)
//   node scripts/yt-auto.mjs avisos --enviar   (manda no Telegram e marca como mandado)
//   node scripts/yt-auto.mjs barrar <código> [--por "Vinicius"]
//
// Ambiente: CONTENTHUB_URL (padrão https://contenthub.vinculodigital.com.br), CONTENTHUB_BOT_TOKEN, e para --enviar
// TELEGRAM_BOT_TOKEN. YT_AUTO_ENV=<arquivo> carrega KEY=valor de um arquivo (ex.: /root/.secrets/contenthub_bot.env).
// Nenhum segredo é impresso.
import { randomBytes } from "node:crypto";
import { open, readFile, stat } from "node:fs/promises";

if (process.env.YT_AUTO_ENV) {
  for (const l of (await readFile(process.env.YT_AUTO_ENV, "utf8")).split("\n")) {
    const m = /^\s*(?:export\s+)?([A-Z0-9_]+)=(.*)$/.exec(l);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const BASE = (process.env.CONTENTHUB_URL || "https://contenthub.vinculodigital.com.br").replace(/\/$/, "");
const TOKEN = process.env.CONTENTHUB_BOT_TOKEN || "";
const die = (msg, code = 1) => { console.error(msg); process.exit(code); };
if (TOKEN.length < 32) die("CONTENTHUB_BOT_TOKEN ausente ou curto.");

const args = process.argv.slice(2);
const opt = {};
const pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--enviar") opt.enviar = true;
  else if (args[i].startsWith("--")) opt[args[i].slice(2)] = args[++i];
  else pos.push(args[i]);
}
const auth = { authorization: `Bearer ${TOKEN}` };
async function api(method, path, body, headers = {}) {
  const r = await fetch(`${BASE}${path}`, { method, headers: { ...auth, ...(body && !(body instanceof Uint8Array) ? { "content-type": "application/json" } : {}), ...headers }, body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) die(`HTTP ${r.status} ${path.split("?")[0]}: ${j.error || ""}${j.field ? ` (${j.field})` : ""}`);
  return j;
}

async function upload(project, file) {
  const total = (await stat(file)).size;
  const id = randomBytes(16).toString("hex");
  const fh = await open(file, "r");
  const PART = 4 * 1024 * 1024;
  const buf = Buffer.alloc(PART);
  try {
    for (let from = 0, tries = 0; ; ) {
      const { bytesRead } = await fh.read(buf, 0, Math.min(PART, total - from), from);
      const q = new URLSearchParams({ project, envio: id, de: String(from), total: String(total), name: file.split("/").pop() });
      let j;
      try {
        j = await api("POST", `/api/automacao/youtube/partes?${q}`, new Uint8Array(buf.subarray(0, bytesRead)), { "content-type": "application/octet-stream" });
      } catch (e) {
        if (++tries > 5) throw e;
        await new Promise((r) => setTimeout(r, 3000 * tries));
        continue;
      }
      tries = 0;
      if (j.done) return j.asset;
      from = j.next;
      process.stderr.write(`\r${Math.round((from / total) * 100)}%`);
    }
  } finally {
    await fh.close();
    process.stderr.write("\n");
  }
}

async function tg(chatId, text) {
  const t = process.env.TELEGRAM_BOT_TOKEN || "";
  if (!t) die("TELEGRAM_BOT_TOKEN ausente: sem --enviar o script só mostra.");
  const r = await fetch(`https://api.telegram.org/bot${t}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }) });
  const j = await r.json().catch(() => ({}));
  return r.ok && j.ok === true;
}

const [cmd, a1] = pos;
if (cmd === "publicar") {
  for (const k of ["project", "ref", "kind", "arquivo", "titulo"]) if (!opt[k]) die(`falta --${k}`);
  const asset = await upload(opt.project, opt.arquivo);
  const description = opt["descricao-arquivo"] ? await readFile(opt["descricao-arquivo"], "utf8") : opt.descricao || "";
  const body = { project: opt.project, ref: opt.ref, kind: opt.kind, asset: asset._id, title: opt.titulo, description, tags: opt.tags || "", date: opt.data, time: opt.hora, publishAt: opt.publishAt, after: opt.after, n: opt.n ? Number(opt.n) : undefined, relatedVideoId: opt.relacionado };
  const r = await api("POST", "/api/automacao/youtube/publicar", body);
  const u = r.upload;
  console.log(`${r.created ? "criado" : "já existia"}: ${u.ref} · ${u.kind} · publica ${u.publishAt} · código ${u.code} · ${u.status}`);
} else if (cmd === "avisos") {
  const r = await api("GET", "/api/automacao/youtube/avisos");
  const all = [...r.previews.map((x) => ({ ...x, tipo: "previa" })), ...r.problems.map((x) => ({ ...x, tipo: "problema" }))];
  if (!all.length) console.log("nada pendente");
  for (const x of all) {
    if (!opt.enviar) { console.log(`--- ${x.tipo} ${x.code} -> chat ${x.chatId || "(sem chat)"}\n${x.text}`); continue; }
    if (!x.chatId) { console.log(`${x.tipo} ${x.code}: política sem chat do Telegram, não mandei`); continue; }
    if (await tg(x.chatId, x.text)) {
      await api("POST", "/api/automacao/youtube/avisos", { id: x.id, tipo: x.tipo });
      console.log(`${x.tipo} ${x.code}: mandado`);
    } else console.log(`${x.tipo} ${x.code}: Telegram recusou, fica para a próxima`);
  }
} else if (cmd === "barrar") {
  if (!a1) die("uso: barrar <código>");
  const r = await api("POST", "/api/automacao/youtube/barrar", { code: a1, por: opt.por || "Vinicius" });
  console.log(`${r.block}: ${r.message}`);
} else die("comandos: publicar | avisos [--enviar] | barrar <código>", 2);
