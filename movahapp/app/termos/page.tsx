import type { Metadata } from "next";
import LegalDocument from "@/components/LegalDocument";
import { loadLegalIdentityServer } from "@/lib/legalIdentityServer";

export const metadata: Metadata = {
  title: "Termos de Uso — Movah",
  description: "Termos de uso da Movah: conta, conteúdo, programas, loja e Pix manual pelo WhatsApp.",
};
export const dynamic = "force-dynamic";

export default async function TermosPage() {
  const identity = await loadLegalIdentityServer();
  return <LegalDocument doc="termos" identity={identity} />;
}
