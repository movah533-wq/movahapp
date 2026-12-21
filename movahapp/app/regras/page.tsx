import type { Metadata } from "next";
import LegalDocument from "@/components/LegalDocument";
import { loadLegalIdentityServer } from "@/lib/legalIdentityServer";

export const metadata: Metadata = {
  title: "Regras da Comunidade — Movah",
  description: "Regras de convivência, saúde responsável, denúncia e moderação na Movah.",
};
export const dynamic = "force-dynamic";

export default async function RegrasPage() {
  const identity = await loadLegalIdentityServer();
  return <LegalDocument doc="regras" identity={identity} />;
}
