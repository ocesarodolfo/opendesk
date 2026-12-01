# Central de Atendimento Multicanal

Sistema de atendimento via WhatsApp para **múltiplos setores** e **múltiplos números** em uma única aplicação, no estilo Chatwoot — atendimento interno e externo centralizado por setor.

## Stack

| Camada | Tecnologia | Observação |
|---|---|---|
| Front-end / Back-end | Next.js 15 (App Router) + React 19 + TypeScript | API Routes + Server Components |
| Estilo & UI | Tailwind CSS 3 + `tailwindcss-animate` + Radix Dialog + `lucide-react` + `sonner` | Tema claro/escuro (`html.dark`) com paleta Ozonteck + WhatsApp |
| Banco | SQLite ou MySQL/MariaDB (via Prisma ORM + `@prisma/adapter-mariadb`) | Suporte a `schema.prisma` (SQLite) e `schema.mysql.prisma` |
| WhatsApp (não-oficial) | Baileys | Pareamento por QR Code, sessão persistida em disco |
| Tempo real & Push | Server-Sent Events (SSE) + Web Push (`web-push`) | Nativo do Next.js + notificações no navegador |
| Autenticação | JWT (`jose`) + hash `bcryptjs`, cookie `httpOnly` | |
| Mídia & Áudio | `media/` local ou S3 (`@aws-sdk/client-s3`) + transcrição (`@xenova/transformers`) | Servidos por rota autenticada `/api/media/...` |
| Futuro | WhatsApp Business / Cloud API da Meta | Arquitetura já preparada — ver `docs/08-integracoes-futuras.md` |

## Estrutura

```
prisma/            schema (SQLite e MySQL), banco e seed
src/app/           telas (login, dashboard, inbox, relatorios, numeros, setores, respostas, usuarios, auditoria, conta)
src/app/api/       rotas de API (audit, auth, contacts, conversations, me, media, numbers, push, quick-replies, realtime, relatorios, sectors, tags, unread, users)
src/components/    componentes globais, modais, toasts e UI base (src/components/ui/)
src/lib/           prisma, auth, escopo, barramento SSE, gerenciador WhatsApp, mídia
docs/              documentação, checklists e roadmap
sessions/          credenciais das sessões do WhatsApp (NÃO versionar)
media/             arquivos de mídia das conversas (NÃO versionar)
```

## Como rodar

```bash
npm install
npm run db:push     # cria o banco SQLite (ou db:push:mysql para MySQL)
npm run db:seed     # cria o usuário admin + setor padrão
npm run dev         # http://localhost:3000
```

Login padrão: **admin@empresa.local** / **admin123** (troque após o primeiro acesso).

Validação manual rápida (com o servidor rodando e seed aplicado):

```bash
node scripts/smoke-test.mjs 3000                 # testa login, APIs, páginas e SSE
node scripts/f3-scope-test.mjs <conversationId>  # teste de escopo por setor (cria e limpa dados temporários)
node scripts/f3-supervisor-test.mjs              # teste do SUPERVISOR
node scripts/f3-quick-replies-test.mjs           # teste das respostas rápidas (auto-limpante)
```

> Guia completo: `docs/04-guia-de-instalacao.md`

## Primeiros passos de uso

1. **Setores** → cadastre os setores da empresa (RH, Financeiro, Suporte...).
2. **Números WhatsApp** → cadastre o número do setor e clique em **Conectar** para escanear o QR com o app: *Dispositivos conectados → Conectar dispositivo*. Recomenda-se número dedicado (veja riscos em `docs/07-operacao-e-suporte.md`).
3. **Usuários** → cadastre os atendentes e supervisores de cada setor.
4. **Inbox** → as conversas chegam em tempo real; o atendimento iniciado assume a conversa e o encerramento a fecha (mensagem nova reabre).

## Módulos prontos

- [x] Login/logout com sessão JWT segura e troca de senha na interface (**Minha conta**)
- [x] Setores e usuários (papéis `ADMIN` / `AGENT` e supervisão por setor)
- [x] Multi-números WhatsApp com pareamento por QR (Baileys) e reconexão automática
- [x] Vinculação número ↔ setor e filtragem do Inbox por escopo/permissão do atendente
- [x] Inbox com filtros (**Todos**, Pendente, Aberto, Encerrado), filtros rápidos, etiquetas e busca (`Ctrl+K`)
- [x] Recebimento e envio de mensagens em tempo real (SSE) com suporte a tema claro/escuro
- [x] **Grupos do WhatsApp**, menções `@`, reações com emoji e citação (reply) clicável para ir à mensagem original
- [x] **Mídia e áudio**: imagem, áudio (com player e transcrição), vídeo e documento (até 25 MB, local ou S3)
- [x] **Respostas rápidas** (`/respostas`, atalho `/` no chat) e **etiquetas/tags** por contato
- [x] **Transferência de conversa** entre atendentes e entre setores
- [x] **Aviso sonoro** (com mudo) e notificações **Web Push**
- [x] **Dashboard**, **Relatórios** (com exportação) e **Auditoria**
- [x] Suporte a **SQLite** e **MySQL/MariaDB** (`scripts/sqlite-to-mysql.mjs`)

## Roadmap (próximas fases)

- [ ] WhatsApp Business (Cloud API da Meta) — canal oficial
- [ ] Instagram DM / Telegram / Webchat (a arquitetura de "canais" já contempla)

Detalhes e checklist completo: `docs/06-roadmap-e-checklists.md`

## Documentação

| Arquivo | Conteúdo |
|---|---|
| `docs/01-visao-geral.md` | Objetivos, personas, modelo multicanal |
| `docs/02-arquitetura.md` | Arquitetura, fluxos, decisões técnicas |
| `docs/03-modelo-de-dados.md` | Dicionário de dados + migração para MySQL |
| `docs/04-guia-de-instalacao.md` | Instalação, ambiente, deploy |
| `docs/05-seguranca.md` | Práticas de segurança da informação |
| `docs/06-roadmap-e-checklists.md` | Fases + checklists de dev, testes e go-live |
| `docs/07-operacao-e-suporte.md` | Runbook operacional e troubleshooting |
| `docs/08-integracoes-futuras.md` | Cloud API da Meta e outros canais |
