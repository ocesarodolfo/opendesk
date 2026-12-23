// Verificacao E2E auto-limpante das melhorias implementadas
// Uso: node scripts/verify-improvements.mjs (respeita TEST_PORT, default 3000)
import http from "node:http";
import path from "node:path";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const PORT = Number(process.env.TEST_PORT || 3000);
const prisma = new PrismaClient();

function request(method, reqPath, { body = null, cookie = "", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: "127.0.0.1",
        port: PORT,
        path: reqPath,
        method,
        headers: {
          ...(payload
            ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }
            : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
      },
      (res) => {
        const setCookies = res.headers["set-cookie"] || [];
        const sessionCookie =
          setCookies.find((c) => c.startsWith("atende_session="))?.split(";")[0] ?? "";
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text: buf.toString("utf8"),
            buffer: buf,
            cookie: sessionCookie,
          });
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function openSse(cookie) {
  const events = [];
  let req = null;
  let resRef = null;
  const ready = new Promise((resolve, reject) => {
    req = http.request(
      {
        host: "127.0.0.1",
        port: PORT,
        path: "/api/realtime",
        method: "GET",
        headers: { Cookie: cookie, Accept: "text/event-stream" },
      },
      (res) => {
        resRef = res;
        let buffer = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          buffer += chunk;
          const parts = buffer.split("\n\n");
          buffer = parts.pop() || "";
          for (const part of parts) {
            const line = part
              .split("\n")
              .find((l) => l.startsWith("data: "));
            if (!line) continue;
            try {
              const evt = JSON.parse(line.slice(6));
              events.push(evt);
              if (evt.type === "connected") resolve();
            } catch {
              /* ignora */
            }
          }
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
  return {
    ready,
    events,
    close() {
      resRef?.destroy();
      req?.destroy();
    },
  };
}

let failures = 0;
function assert(label, condition, detail = "") {
  if (!condition) failures += 1;
  console.log(`${condition ? "PASS" : "FAIL"} | ${label}${detail ? ` | ${detail}` : ""}`);
}

const stamp = Date.now();
const cleanup = {
  userIds: [],
  sectorIds: [],
  numberIds: [],
  contactIds: [],
  conversationIds: [],
  mediaFile: null,
};

let sseAdmin = null;
let sseOther = null;

try {
  // Setup de usuarios e setores temporarios diretamente via Prisma
  const pwdHash = await bcrypt.hash("Teste@1234", 10);
  const admin = await prisma.user.create({
    data: {
      name: `Admin Verify ${stamp}`,
      email: `admin-verify-${stamp}@temp.local`,
      passwordHash: pwdHash,
      role: "ADMIN",
      active: true,
    },
  });
  cleanup.userIds.push(admin.id);

  const sectorA = await prisma.sector.create({ data: { name: `Setor-A-${stamp}` } });
  const sectorB = await prisma.sector.create({ data: { name: `Setor-B-${stamp}` } });
  cleanup.sectorIds.push(sectorA.id, sectorB.id);

  const agentA = await prisma.user.create({
    data: {
      name: `Agente A ${stamp}`,
      email: `agenta-${stamp}@temp.local`,
      passwordHash: pwdHash,
      role: "AGENT",
      active: true,
      memberships: { create: { sectorId: sectorA.id } },
    },
  });
  const agentB = await prisma.user.create({
    data: {
      name: `Agente B ${stamp}`,
      email: `agentb-${stamp}@temp.local`,
      passwordHash: pwdHash,
      role: "AGENT",
      active: true,
      memberships: { create: { sectorId: sectorB.id } },
    },
  });
  cleanup.userIds.push(agentA.id, agentB.id);

  const numberA = await prisma.whatsAppNumber.create({
    data: { label: `Num-A-${stamp}`, sectorId: sectorA.id, status: "DISCONNECTED", active: true },
  });
  cleanup.numberIds.push(numberA.id);

  // Login
  const adminLogin = await request("POST", "/api/auth/login", {
    body: { email: admin.email, password: "Teste@1234" },
  });
  assert("login admin", adminLogin.status === 200 && !!adminLogin.cookie, `status=${adminLogin.status}`);
  const adminCookie = adminLogin.cookie;

  const agentALogin = await request("POST", "/api/auth/login", {
    body: { email: agentA.email, password: "Teste@1234" },
  });
  const agentBLogin = await request("POST", "/api/auth/login", {
    body: { email: agentB.email, password: "Teste@1234" },
  });
  assert("login agentes A/B", agentALogin.status === 200 && agentBLogin.status === 200);

  // 1) Criar conversa ativa (POST /api/conversations) sem mensagem inicial
  const outPhone = `55279${String(stamp).slice(-8)}`;
  const createdConvRes = await request("POST", "/api/conversations", {
    cookie: agentALogin.cookie,
    body: {
      whatsappNumberId: numberA.id,
      phone: outPhone,
      name: `Cliente Verify ${stamp}`,
    },
  });
  assert("POST /api/conversations cria conversa ativa", createdConvRes.status === 201, `status=${createdConvRes.status}`);
  const createdConv = JSON.parse(createdConvRes.text);
  cleanup.conversationIds.push(createdConv.id);
  cleanup.contactIds.push(createdConv.contactId);

  // Agente B (outro setor) nao pode ver numero do setor A em ?scoped=1
  const scopedNumB = await request("GET", "/api/numbers?scoped=1", { cookie: agentBLogin.cookie });
  const scopedIdsB = JSON.parse(scopedNumB.text).map((n) => n.id);
  assert("GET /api/numbers?scoped=1 filtra por setor", !scopedIdsB.includes(numberA.id));

  // 2) Paginacao: inserir 25 mensagens e buscar limit=10 + before=<cursor>
  const baseTime = Date.now() - 3600 * 1000;
  const searchToken = `TOKENBUSCA_${stamp}`;
  for (let i = 1; i <= 25; i += 1) {
    await prisma.message.create({
      data: {
        conversationId: createdConv.id,
        direction: i % 2 === 0 ? "OUTGOING" : "INCOMING",
        content: i === 5 ? `Mensagem antiga com ${searchToken}` : `Msg ${String(i).padStart(2, "0")}`,
        createdAt: new Date(baseTime + i * 1000),
      },
    });
  }
  const page1Res = await request("GET", `/api/conversations/${createdConv.id}?limit=10`, {
    cookie: adminCookie,
  });
  const page1 = JSON.parse(page1Res.text);
  assert(
    "paginacao pagina 1 traz as 10 mais recentes",
    page1Res.status === 200 &&
      page1.messages.length === 10 &&
      page1.messages[0].content === "Msg 16" &&
      page1.messages[9].content === "Msg 25" &&
      page1.hasMore === true &&
      !!page1.nextCursor,
    `len=${page1.messages?.length} first=${page1.messages?.[0]?.content} last=${page1.messages?.[9]?.content}`
  );

  const page2Res = await request(
    "GET",
    `/api/conversations/${createdConv.id}?limit=10&before=${encodeURIComponent(page1.nextCursor)}`,
    { cookie: adminCookie }
  );
  const page2 = JSON.parse(page2Res.text);
  assert(
    "paginacao pagina 2 traz 6..15 sem duplicar",
    page2Res.status === 200 &&
      page2.messages.length === 10 &&
      page2.messages[0].content === "Msg 06" &&
      page2.messages[9].content === "Msg 15" &&
      page2.hasMore === true,
    `first=${page2.messages?.[0]?.content} last=${page2.messages?.[9]?.content}`
  );

  const page3Res = await request(
    "GET",
    `/api/conversations/${createdConv.id}?limit=10&before=${encodeURIComponent(page2.nextCursor)}`,
    { cookie: adminCookie }
  );
  const page3 = JSON.parse(page3Res.text);
  assert(
    "paginacao pagina 3 traz restantes 1..5 e hasMore=false",
    page3Res.status === 200 && page3.messages.length === 5 && page3.hasMore === false,
    `len=${page3.messages?.length} hasMore=${page3.hasMore}`
  );

  // 3) Busca por conteudo de mensagem
  const searchRes = await request(
    "GET",
    `/api/conversations?q=${encodeURIComponent(searchToken)}`,
    { cookie: adminCookie }
  );
  const searchIds = JSON.parse(searchRes.text).map((c) => c.id);
  assert("busca por conteudo de mensagem encontra conversa", searchIds.includes(createdConv.id));

  // 4) SSE: nao deve vazar message:new / message:update / conversation:read para agente B
  sseAdmin = openSse(adminCookie);
  sseOther = openSse(agentBLogin.cookie);
  await Promise.all([sseAdmin.ready, sseOther.ready]);

  // 5) Nota interna (nao precisa WA conectado e nao entra no preview)
  const noteRes = await request("POST", `/api/conversations/${createdConv.id}/messages`, {
    cookie: agentALogin.cookie,
    body: { content: `Nota secreta ${stamp}`, isInternal: true },
  });
  assert("POST nota interna funciona sem WA conectado", noteRes.status === 200, `status=${noteRes.status}`);
  const noteData = JSON.parse(noteRes.text);
  assert("nota interna retornada com isInternal=true", noteData.message?.isInternal === true);
  assert(
    "mensagem enviada registra sentByUserId e senderName",
    noteData.message?.sentByUserId === agentA.id && noteData.message?.senderName === agentA.name,
    `sentByUserId=${noteData.message?.sentByUserId} senderName=${noteData.message?.senderName}`
  );
  const detAfterNote = JSON.parse(
    (await request("GET", `/api/conversations/${createdConv.id}?limit=10`, { cookie: adminCookie })).text
  );
  const persistedNote = detAfterNote.messages?.find((m) => m.id === noteData.message?.id);
  assert(
    "GET /api/conversations/[id] expoe sentByUserId e senderName",
    persistedNote?.sentByUserId === agentA.id && persistedNote?.senderName === agentA.name
  );

  // Redirecionamento padrao para /inbox
  const rootRedir = await request("GET", "/", { cookie: adminCookie });
  const loginRedir = await request("GET", "/login", { cookie: adminCookie });
  assert(
    "raiz / e /login autenticado redirecionam para /inbox",
    [302, 307, 308].includes(rootRedir.status) &&
      String(rootRedir.headers.location || "").endsWith("/inbox") &&
      [302, 307, 308].includes(loginRedir.status) &&
      String(loginRedir.headers.location || "").endsWith("/inbox"),
    `root=${rootRedir.status}:${rootRedir.headers.location} login=${loginRedir.status}:${loginRedir.headers.location}`
  );

  const listAfterNote = await request("GET", `/api/conversations?q=${encodeURIComponent(outPhone)}`, {
    cookie: agentALogin.cookie,
  });
  const convRow = JSON.parse(listAfterNote.text).find((c) => c.id === createdConv.id);
  assert(
    "nota interna nao entra no preview da lista",
    convRow && !String(convRow.lastMessage).includes(`Nota secreta ${stamp}`),
    `preview=${convRow?.lastMessage}`
  );

  // 6) Transcricao persistida (PATCH /api/conversations/[id]/messages)
  const audioMsg = await prisma.message.create({
    data: {
      conversationId: createdConv.id,
      direction: "INCOMING",
      content: "",
      mediaUrl: "fake-audio.ogg",
      mediaType: "audio/ogg",
      viewed: false,
      createdAt: new Date(),
    },
  });
  const trRes = await request("PATCH", `/api/conversations/${createdConv.id}/messages`, {
    cookie: agentALogin.cookie,
    body: { messageId: audioMsg.id, transcript: `Transcricao teste ${stamp}` },
  });
  assert(
    "PATCH transcricao salva no banco",
    trRes.status === 200 && JSON.parse(trRes.text).transcript === `Transcricao teste ${stamp}`
  );

  // Dispara conversation:read no setor A
  await request("POST", `/api/conversations/${createdConv.id}/read`, {
    cookie: agentALogin.cookie,
  });

  await new Promise((r) => setTimeout(r, 350));

  const adminSawNew = sseAdmin.events.some(
    (e) => e.type === "message:new" && e.conversationId === createdConv.id
  );
  const adminSawUpdate = sseAdmin.events.some(
    (e) => e.type === "message:update" && e.conversationId === createdConv.id
  );
  const adminSawRead = sseAdmin.events.some(
    (e) => e.type === "conversation:read" && e.conversationId === createdConv.id
  );
  const otherSawAny = sseOther.events.some((e) => e.conversationId === createdConv.id);
  assert("SSE admin recebe eventos do setor A", adminSawNew && adminSawUpdate && adminSawRead, `new=${adminSawNew} upd=${adminSawUpdate} read=${adminSawRead}`);
  assert("SSE agente B NAO recebe eventos do setor A", !otherSawAny, `leaked=${sseOther.events.filter((e) => e.conversationId === createdConv.id).map((e) => e.type).join(",")}`);

  // 7) Relatorios: conversa criada ha 2 dias e encerrada hoje deve contar em "hoje"
  const oldClosedConv = await prisma.conversation.create({
    data: {
      contactId: createdConv.contactId,
      whatsappNumberId: numberA.id,
      sectorId: sectorA.id,
      assignedUserId: agentA.id,
      status: "CLOSED",
      createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      closedAt: new Date(),
      lastMessageAt: new Date(),
    },
  });
  cleanup.conversationIds.push(oldClosedConv.id);

  const reportRes = await request("GET", `/api/relatorios/export?range=hoje&sectorId=${sectorA.id}`, {
    cookie: adminCookie,
  });
  assert("relatorio hoje inclui encerrada criada ontem", reportRes.status === 200 && reportRes.text.includes("Conversas encerradas no periodo;1"), reportRes.text.split("\r\n").find((l) => l.startsWith("Conversas encerradas")));

  // 8) Streaming HTTP Range 206 em /api/media/[name]
  const mediaName = `msg-verify-${stamp}.txt`;
  const mediaPath = path.resolve(process.cwd(), process.env.MEDIA_DIR ?? "./media");
  await mkdir(mediaPath, { recursive: true });
  await writeFile(path.join(mediaPath, mediaName), "0123456789ABCDEF");
  cleanup.mediaFile = path.join(mediaPath, mediaName);

  const rangeRes = await request("GET", `/api/media/${mediaName}`, {
    cookie: adminCookie,
    headers: { Range: "bytes=2-5" },
  });
  assert(
    "streaming /api/media retorna 206 com chunk exato",
    rangeRes.status === 206 && rangeRes.text === "2345" && rangeRes.headers["content-range"] === "bytes 2-5/16",
    `status=${rangeRes.status} body=${rangeRes.text} range=${rangeRes.headers["content-range"]}`
  );

  // 9) Encerrar conversa e iniciar NOVA conversa com o mesmo contato (sem reabrir a anterior)
  const closeConvRes = await request("PATCH", `/api/conversations/${createdConv.id}`, {
    cookie: agentALogin.cookie,
    body: { status: "CLOSED" },
  });
  assert("encerra conversa A antes de iniciar nova", closeConvRes.status === 200);

  const contactsARes = await request("GET", `/api/contacts?q=${encodeURIComponent(outPhone)}`, {
    cookie: agentALogin.cookie,
  });
  const contactsAIds = JSON.parse(contactsARes.text).map((c) => c.id);
  const contactsBRes = await request("GET", `/api/contacts?q=${encodeURIComponent(outPhone)}`, {
    cookie: agentBLogin.cookie,
  });
  const contactsBIds = JSON.parse(contactsBRes.text).map((c) => c.id);
  assert(
    "GET /api/contacts respeita escopo de setor",
    contactsARes.status === 200 &&
      contactsAIds.includes(createdConv.contactId) &&
      !contactsBIds.includes(createdConv.contactId)
  );

  const newFromClosedRes = await request("POST", "/api/conversations", {
    cookie: agentALogin.cookie,
    body: { whatsappNumberId: numberA.id, contactId: createdConv.contactId },
  });
  const newFromClosed = JSON.parse(newFromClosedRes.text);
  if (newFromClosed?.id && newFromClosed.id !== createdConv.id) {
    cleanup.conversationIds.push(newFromClosed.id);
  }
  const prevConvDb = await prisma.conversation.findUnique({
    where: { id: createdConv.id },
    select: { status: true, closedAt: true },
  });
  assert(
    "POST /api/conversations com contactId cria nova conversa e mantem anterior CLOSED",
    newFromClosedRes.status === 201 &&
      newFromClosed.id !== createdConv.id &&
      newFromClosed.status === "OPEN" &&
      newFromClosed.reusedExisting === false &&
      prevConvDb?.status === "CLOSED" &&
      prevConvDb?.closedAt !== null,
    `status=${newFromClosedRes.status} newId=${newFromClosed?.id} oldStatus=${prevConvDb?.status}`
  );

  // 9b) CRUD de contatos (POST, duplicata 409, GET paginado, DELETE 403/200)
  const manualPhone = `55278${String(stamp).slice(-8)}`;
  const createContactRes = await request("POST", "/api/contacts", {
    cookie: agentALogin.cookie,
    body: { phone: manualPhone, name: `Contato Manual ${stamp}` },
  });
  const manualContact = JSON.parse(createContactRes.text);
  if (manualContact?.id) cleanup.contactIds.push(manualContact.id);
  assert("POST /api/contacts cria contato manual", createContactRes.status === 201, `status=${createContactRes.status}`);

  const dupContactRes = await request("POST", "/api/contacts", {
    cookie: agentALogin.cookie,
    body: { phone: manualPhone, name: "Duplicado" },
  });
  assert("POST /api/contacts bloqueia duplicata (409)", dupContactRes.status === 409, `status=${dupContactRes.status}`);

  const pagedContactsRes = await request("GET", `/api/contacts?page=1&limit=10&q=${encodeURIComponent(manualPhone)}`, {
    cookie: adminCookie,
  });
  const pagedContacts = JSON.parse(pagedContactsRes.text);
  assert(
    "GET /api/contacts?page=1 retorna formato paginado",
    pagedContactsRes.status === 200 &&
      Array.isArray(pagedContacts.items) &&
      typeof pagedContacts.total === "number" &&
      typeof pagedContacts.totalPages === "number" &&
      pagedContacts.items.some((c) => c.id === manualContact.id)
  );

  const delContactAgentRes = await request("DELETE", `/api/contacts/${manualContact.id}`, {
    cookie: agentALogin.cookie,
  });
  assert("DELETE /api/contacts/[id] bloqueia AGENT (403)", delContactAgentRes.status === 403, `status=${delContactAgentRes.status}`);

  const delContactAdminRes = await request("DELETE", `/api/contacts/${manualContact.id}`, {
    cookie: adminCookie,
  });
  assert("DELETE /api/contacts/[id] permite ADMIN (200)", delContactAdminRes.status === 200, `status=${delContactAdminRes.status}`);
  cleanup.contactIds = cleanup.contactIds.filter((id) => id !== manualContact.id);

  // 10) Revogacao imediata de sessao ao inativar usuario
  const deactivateRes = await request("PATCH", `/api/users/${agentA.id}`, {
    cookie: adminCookie,
    body: { active: false },
  });
  assert("admin inativa agente A", deactivateRes.status === 200);
  const afterDeactivate = await request("GET", "/api/me", { cookie: agentALogin.cookie });
  assert("cookie antigo do usuario inativado retorna 401 imediatamente", afterDeactivate.status === 401, `status=${afterDeactivate.status}`);

  if (failures > 0) {
    console.error(`\nTotal de falhas: ${failures}`);
    process.exitCode = 1;
  } else {
    console.log("\nTODOS OS TESTES PASSARAM!");
  }
} finally {
  sseAdmin?.close();
  sseOther?.close();
  if (cleanup.mediaFile) {
    await rm(cleanup.mediaFile, { force: true }).catch(() => undefined);
  }
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { entityId: { in: cleanup.conversationIds } },
        { entityId: { in: cleanup.userIds } },
        { actorId: { in: cleanup.userIds } },
      ],
    },
  });
  await prisma.conversation.deleteMany({ where: { id: { in: cleanup.conversationIds } } });
  await prisma.contact.deleteMany({ where: { id: { in: cleanup.contactIds } } });
  await prisma.whatsAppNumber.deleteMany({ where: { id: { in: cleanup.numberIds } } });
  await prisma.sectorMembership.deleteMany({ where: { userId: { in: cleanup.userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: cleanup.userIds } } });
  await prisma.sector.deleteMany({ where: { id: { in: cleanup.sectorIds } } });
  await prisma.$disconnect();
}
