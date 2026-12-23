import { requireSession } from "@/lib/auth";
import ContatosClient from "./contatos-client";

export const dynamic = "force-dynamic";

export default async function ContatosPage() {
  const session = await requireSession();
  return (
    <div>
      <h1 className="text-2xl font-semibold">Contatos</h1>
      <p className="mt-1 text-sm text-slate-500">
        Consulte, edite e inicie atendimentos com seus contatos e grupos do WhatsApp.
      </p>
      <div className="mt-6 space-y-6">
        <ContatosClient isAdmin={session.role === "ADMIN"} />
      </div>
    </div>
  );
}
