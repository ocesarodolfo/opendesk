import { Prisma } from "@prisma/client";
import {
  CheckCircle2,
  Clock,
  Filter,
  MessageCircle,
  RotateCcw,
  Search,
  Smartphone,
  Users,
} from "lucide-react";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { conversationVisibilityFilter, getSectorScope } from "@/lib/scope";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const dynamic = "force-dynamic";

type DashRange = "hoje" | "7d" | "30d" | "tudo";

function parseRange(raw?: string): DashRange {
  if (raw === "hoje" || raw === "7d" || raw === "30d" || raw === "tudo") return raw;
  return "hoje";
}

function rangeStart(range: DashRange): Date | null {
  if (range === "tudo") return null;
  if (range === "hoje") {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const days = range === "7d" ? 7 : 30;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

const VALID_STATUSES = new Set(["OPEN", "PENDING", "CLOSED"]);

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    range?: string;
    sectorId?: string;
    numberId?: string;
    status?: string;
    q?: string;
  }>;
}) {
  const session = await requireSession();
  const scope = await getSectorScope(session);
  // escopo por setor (F3): contagens e ultimas conversas respeitam o que
  // o usuario pode ver (ADMIN: tudo; agente: seus setores + numeros sem setor)
  const visibility = conversationVisibilityFilter(scope);

  const params = await searchParams;
  const range = parseRange(params.range);
  const sectorId = (params.sectorId ?? "").trim();
  const numberId = (params.numberId ?? "").trim();
  const status = VALID_STATUSES.has(params.status ?? "") ? (params.status as string) : "";
  const q = (params.q ?? "").trim();
  const periodFrom = rangeStart(range);

  // Opcoes de filtros respeitando o escopo do usuario
  const [sectorOptions, numberOptions] = await Promise.all([
    prisma.sector.findMany({
      where: scope.kind === "ALL" ? undefined : { id: { in: scope.sectorIds } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.whatsAppNumber.findMany({
      where:
        scope.kind === "ALL"
          ? undefined
          : {
              OR: [{ sectorId: { in: scope.sectorIds } }, { sectorId: null }],
            },
      orderBy: { label: "asc" },
      select: { id: true, label: true },
    }),
  ]);

  // Filtro base (visibilidade + setor/numero/busca selecionados)
  const baseWhere: Prisma.ConversationWhereInput = { ...visibility };
  if (sectorId === "__none__") baseWhere.sectorId = null;
  else if (sectorId) baseWhere.sectorId = sectorId;
  if (numberId) baseWhere.whatsappNumberId = numberId;
  if (q) {
    baseWhere.contact = {
      OR: [{ name: { contains: q } }, { phone: { contains: q } }],
    };
  }

  const listWhere: Prisma.ConversationWhereInput = {
    ...baseWhere,
    ...(status ? { status } : {}),
    ...(periodFrom ? { lastMessageAt: { gte: periodFrom } } : {}),
  };

  const numberWhere: Prisma.WhatsAppNumberWhereInput = {
    ...(sectorId === "__none__"
      ? { sectorId: null }
      : sectorId
        ? { sectorId }
        : scope.kind === "ALL"
          ? {}
          : { OR: [{ sectorId: { in: scope.sectorIds } }, { sectorId: null }] }),
    ...(numberId ? { id: numberId } : {}),
  };

  const closedLabel =
    range === "hoje"
      ? "Encerradas hoje"
      : range === "7d"
        ? "Encerradas (7d)"
        : range === "30d"
          ? "Encerradas (30d)"
          : "Encerradas (total)";

  const [openCount, pendingCount, closedInPeriod, connectedNumbers, totalNumbers, contacts, recent] =
    await Promise.all([
      prisma.conversation.count({
        where: { AND: [baseWhere, { status: "OPEN" }] },
      }),
      prisma.conversation.count({
        where: { AND: [baseWhere, { status: "PENDING" }] },
      }),
      prisma.conversation.count({
        where: {
          AND: [
            baseWhere,
            { status: "CLOSED" },
            ...(periodFrom ? [{ lastMessageAt: { gte: periodFrom } }] : []),
          ],
        },
      }),
      prisma.whatsAppNumber.count({ where: { ...numberWhere, status: "CONNECTED" } }),
      prisma.whatsAppNumber.count({ where: numberWhere }),
      prisma.contact.count(),
      prisma.conversation.findMany({
        where: listWhere,
        orderBy: { lastMessageAt: "desc" },
        take: 10,
        include: { contact: true, sector: true, whatsappNumber: true, assignedUser: true },
      }),
    ]);

  const cards = [
    {
      label: "Em atendimento",
      value: openCount,
      tone: "text-emerald-600",
      iconBg: "bg-emerald-100 text-emerald-700",
      Icon: MessageCircle,
    },
    {
      label: "Aguardando",
      value: pendingCount,
      tone: "text-amber-600",
      iconBg: "bg-amber-100 text-amber-700",
      Icon: Clock,
    },
    {
      label: closedLabel,
      value: closedInPeriod,
      tone: "text-slate-800",
      iconBg: "bg-slate-100 text-slate-700",
      Icon: CheckCircle2,
    },
    {
      label: "Números conectados",
      value: `${connectedNumbers}/${totalNumbers}`,
      tone: "text-sky-600",
      iconBg: "bg-sky-100 text-sky-700",
      Icon: Smartphone,
    },
    {
      label: "Contatos cadastrados",
      value: contacts,
      tone: "text-slate-800",
      iconBg: "bg-slate-100 text-slate-700",
      Icon: Users,
    },
  ];

  const hasFilters = Boolean(range !== "hoje" || sectorId || numberId || status || q);

  return (
    <div>
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <p className="mt-1 text-sm text-slate-500">
        Visão geral dos atendimentos, números conectados e conversas recentes.
      </p>

      <div className="mt-6 space-y-6">
        {/* Filtros */}
        <Card className="p-4">
          <form method="GET" action="/dashboard">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-600">Busca (contato)</label>
                <div className="relative mt-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
                    aria-hidden
                  />
                  <input
                    name="q"
                    defaultValue={q}
                    placeholder="Nome ou telefone..."
                    className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-sm transition-colors focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Período</label>
                <select
                  name="range"
                  defaultValue={range}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm transition-colors focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                >
                  <option value="hoje">Hoje</option>
                  <option value="7d">Últimos 7 dias</option>
                  <option value="30d">Últimos 30 dias</option>
                  <option value="tudo">Todo o período</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Setor</label>
                <select
                  name="sectorId"
                  defaultValue={sectorId}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm transition-colors focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                >
                  <option value="">Todos</option>
                  <option value="__none__">Sem setor</option>
                  {sectorOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Número WhatsApp</label>
                <select
                  name="numberId"
                  defaultValue={numberId}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm transition-colors focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                >
                  <option value="">Todos</option>
                  {numberOptions.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Status</label>
                <select
                  name="status"
                  defaultValue={status}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm transition-colors focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                >
                  <option value="">Todos</option>
                  <option value="OPEN">Aberto</option>
                  <option value="PENDING">Pendente</option>
                  <option value="CLOSED">Encerrado</option>
                </select>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm">
                <Filter className="h-3.5 w-3.5" aria-hidden />
                Aplicar filtros
              </Button>
              {hasFilters && (
                <a
                  href="/dashboard"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                  Limpar filtros
                </a>
              )}
            </div>
          </form>
        </Card>

        {/* KPIs */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {cards.map((card) => {
            const Icon = card.Icon;
            return (
              <Card key={card.label} className="p-4 transition-shadow hover:shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    {card.label}
                  </p>
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${card.iconBg}`}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                </div>
                <p className={`mt-2 text-2xl font-bold tracking-tight ${card.tone}`}>
                  {card.value}
                </p>
              </Card>
            );
          })}
        </div>

        {/* Últimas conversas */}
        <div>
          <h2 className="text-lg font-semibold">Últimas conversas</h2>
          <Card className="mt-3 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Contato</th>
                    <th className="px-4 py-3 font-semibold">Número</th>
                    <th className="px-4 py-3 font-semibold">Setor</th>
                    <th className="px-4 py-3 font-semibold">Atendente</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Última mensagem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recent.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Nenhuma conversa encontrada para os filtros selecionados.
                      </td>
                    </tr>
                  )}
                  {recent.map((c) => (
                    <tr key={c.id} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {c.contact.name ?? c.contact.phone}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{c.whatsappNumber.label}</td>
                      <td className="px-4 py-3 text-slate-600">{c.sector?.name ?? "—"}</td>
                      <td className="px-4 py-3 text-slate-600">{c.assignedUser?.name ?? "—"}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={c.status} />
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        {c.lastMessageAt.toLocaleString("pt-BR")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const variantMap: Record<string, "whatsapp" | "warning" | "default"> = {
    OPEN: "whatsapp",
    PENDING: "warning",
    CLOSED: "default",
  };
  const labels: Record<string, string> = {
    OPEN: "Aberto",
    PENDING: "Pendente",
    CLOSED: "Encerrado",
  };
  return (
    <Badge variant={variantMap[status] ?? "default"}>
      {labels[status] ?? status}
    </Badge>
  );
}
