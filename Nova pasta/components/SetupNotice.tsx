import Link from "next/link";
import { APP_NAME } from "@/lib/supabase";

export default function SetupNotice() {
  return (
    <main className="auth-wrap">
      <section className="card setup">
        {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="brand-logo" src="/movah-logo.webp" alt={APP_NAME} />
        <p className="tagline">
          O aplicativo foi construído, mas ainda precisa ser conectado ao projeto Supabase da Movah
          para funcionar com contas e dados reais.
        </p>
        <div className="notice">
          Nenhum dado simulado é exibido no app real. Configure as variáveis abaixo e reinicie o servidor.
        </div>
        <p>
          <Link className="btn" href="/local">Abrir modo local de teste (sem Supabase)</Link>
        </p>
        <p className="muted">
          O modo local é só para você ver as telas no seu computador: dados de exemplo ficam
          neste navegador e nada é venda ou pagamento real.
        </p>
        <pre>{`NEXT_PUBLIC_APP_NAME=Movah
NEXT_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=SUA_CHAVE_ANON_PUBLICA`}</pre>
        <p className="muted">
          Antes disso, aplique as cinco migrations em <code>supabase/migrations/</code>, na ordem dos nomes:
          schema, admin comercial, Pix manual por WhatsApp, dashboard/auditoria do Admin e CRM desktop do Admin.
          Depois promova sua conta a admin e entre em <code>/admin</code>. O passo a passo completo está no README.
        </p>
      </section>
    </main>
  );
}
