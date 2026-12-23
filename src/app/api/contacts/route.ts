import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { conversationVisibilityFilter, getSectorScope } from "@/lib/scope";
import { auditLog, AUDIT_ACTIONS } from "@/lib/audit";

function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith("55")) {
    return `55${digits}`;
  }
  return digits;
}

function brazilPhoneVariants(phone: string): string[] {
  const out = new Set<string>([phone]);
  if (phone.startsWith("55") && phone.length === 13 && phone[4] === "9") {
    out.add(`${phone.slice(0, 4)}${phone.slice(5)}`);
  } else if (phone.startsWith("55") && phone.length === 12) {
    out.add(`${phone.slice(0, 4)}9${phone.slice(4)}`);
  }
  return [...out];
}

// Lista contatos e grupos visiveis no escopo do usuario.
// Sem `page`: retorna array simples (retrocompatibilidade com NewConversationModal).
// Com `page`: retorna { items, total, page, limit, totalPages } para a tela /contatos.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });

  const scope = await getSectorScope(session);
  const visibility = conversationVisibilityFilter(scope);
  const sp = req.nextUrl.searchParams;
  const q = sp.get("q")?.trim() || "";
  const hasPageParam = sp.has("page");

  if (!hasPageParam) {
    const contacts = await prisma.contact.findMany({
      where: {
        conversations: { some: visibility },
        ...(q
          ? {
              OR: [
                { name: { contains: q } },
                { pushName: { contains: q } },
                { phone: { contains: q } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        pushName: true,
        phone: true,
        isGroup: true,
        conversations: {
          where: visibility,
          orderBy: { lastMessageAt: "desc" },
          take: 1,
          select: {
            whatsappNumberId: true,
            status: true,
            lastMessageAt: true,
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 30,
    });

    return NextResponse.json(
      contacts.map((c) => {
        const last = c.conversations[0];
        return {
          id: c.id,
          name: c.name,
          pushName: c.pushName,
          phone: c.phone,
          isGroup: c.isGroup,
          lastWhatsappNumberId: last?.whatsappNumberId ?? null,
          lastStatus: last?.status ?? null,
        };
      })
    );
  }

  const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(sp.get("limit") ?? "25", 10) || 25));
  const type = sp.get("type")?.trim() || "all";
  const tagId = sp.get("tagId")?.trim() || "";

  const andFilters: Prisma.ContactWhereInput[] = [];
  if (scope.kind !== "ALL") {
    andFilters.push({
      OR: [
        { conversations: { some: visibility } },
        { conversations: { none: {} } },
      ],
    });
  }
  if (type === "person") andFilters.push({ isGroup: false });
  else if (type === "group") andFilters.push({ isGroup: true });
  if (tagId) andFilters.push({ tags: { some: { tagId } } });
  if (q) {
    andFilters.push({
      OR: [
        { name: { contains: q } },
        { pushName: { contains: q } },
        { phone: { contains: q } },
      ],
    });
  }

  const where: Prisma.ContactWhereInput = andFilters.length > 0 ? { AND: andFilters } : {};

  const [total, contacts] = await Promise.all([
    prisma.contact.count({ where }),
    prisma.contact.findMany({
      where,
      select: {
        id: true,
        name: true,
        pushName: true,
        phone: true,
        isGroup: true,
        createdAt: true,
        updatedAt: true,
        tags: {
          select: {
            tag: { select: { id: true, name: true, color: true } },
          },
        },
        _count: {
          select: {
            conversations: scope.kind === "ALL" ? true : { where: visibility },
          },
        },
        conversations: {
          where: visibility,
          orderBy: { lastMessageAt: "desc" },
          take: 1,
          select: {
            id: true,
            whatsappNumberId: true,
            status: true,
            lastMessageAt: true,
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return NextResponse.json({
    items: contacts.map((c) => {
      const last = c.conversations[0];
      return {
        id: c.id,
        name: c.name,
        pushName: c.pushName,
        phone: c.phone,
        isGroup: c.isGroup,
        tags: c.tags.map((t) => t.tag),
        conversationsCount: c._count.conversations,
        lastConversationId: last?.id ?? null,
        lastWhatsappNumberId: last?.whatsappNumberId ?? null,
        lastStatus: last?.status ?? null,
        lastMessageAt: last?.lastMessageAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      };
    }),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

// Cadastro manual de contato
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Nao autenticado" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
  const phone = normalizePhone(rawPhone);
  if (!phone) {
    return NextResponse.json(
      { error: "Informe um telefone válido com DDD (10 a 15 dígitos)." },
      { status: 400 }
    );
  }

  const name =
    typeof body.name === "string" ? body.name.trim().slice(0, 120) || null : null;
  const tagIds: string[] = Array.isArray(body.tagIds)
    ? [
        ...new Set<string>(
          (body.tagIds as unknown[]).filter(
            (t): t is string => typeof t === "string" && t.trim() !== ""
          )
        ),
      ]
    : [];

  const variants = brazilPhoneVariants(phone);
  const existing = await prisma.contact.findFirst({
    where: { phone: { in: variants }, isGroup: false },
    select: { id: true, phone: true },
  });
  if (existing) {
    return NextResponse.json(
      { error: "Já existe um contato cadastrado com este telefone." },
      { status: 409 }
    );
  }

  const contact = await prisma.contact.create({
    data: {
      phone,
      name,
      isGroup: false,
      jid: `${phone}@s.whatsapp.net`,
      ...(tagIds.length > 0
        ? {
            tags: {
              create: tagIds.map((tagId) => ({ tagId })),
            },
          }
        : {}),
    },
    select: {
      id: true,
      name: true,
      pushName: true,
      phone: true,
      isGroup: true,
      tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
    },
  });

  void auditLog({
    action: AUDIT_ACTIONS.CONTATO_CRIADO,
    entity: "Contact",
    entityId: contact.id,
    detail: `contato "${contact.name ?? contact.phone}" (${contact.phone})`,
    session,
    req,
  });

  return NextResponse.json(
    {
      ...contact,
      tags: contact.tags.map((t) => t.tag),
    },
    { status: 201 }
  );
}
