import type { Metadata } from "next";
import LocalMode from "@/components/LocalMode";
import "./local.css";

export const metadata: Metadata = {
  title: "Movah — modo local de teste (sem Supabase)",
  description:
    "Modo local de teste da Movah: navegue pelas telas no seu computador, sem Supabase. Dados de exemplo só neste navegador.",
  manifest: "/local-manifest.webmanifest",
};

/**
 * Rota opt-in do modo local de teste. Não usa Supabase nem variáveis de
 * ambiente; o app real continua nas outras rotas, sem alteração.
 */
export default function LocalPage() {
  return <LocalMode />;
}
