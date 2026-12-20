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
          Nenhum dado simulado é exibido no app real. Configure as variáveis abaixo na Vercel e faça um novo deploy.
        </div>
        <pre>{`NEXT_PUBLIC_APP_NAME=Movah
NEXT_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=SUA_CHAVE_ANON_PUBLICA`}</pre>
        <p className="muted">
          Antes disso, rode o SQL completo em <code>supabase/movah_banco_completo.sql</code> num projeto Supabase novo.
          Depois promova sua conta a admin e entre em <code>/admin</code>. O passo a passo completo está no README.
        </p>
      </section>
    </main>
  );
}
