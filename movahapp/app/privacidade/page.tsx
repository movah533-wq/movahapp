import type { Metadata } from "next";
import LegalDocument from "@/components/LegalDocument";
import { loadLegalIdentityServer } from "@/lib/legalIdentityServer";

export const metadata: Metadata = {
  title: "Política de Privacidade — Movah",
  description: "Como a Movah trata seus dados pessoais, sua evolução privada e seus direitos na LGPD.",
};
export const dynamic = "force-dynamic";

export default async function PrivacidadePage() {
  const identity = await loadLegalIdentityServer();
  return <LegalDocument doc="privacidade" identity={identity} />;
}
