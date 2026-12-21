import MovahLogo from "@/components/MovahLogo";
import Link from "next/link";

export default function SetupNotice() {
  return (
    <main className="auth-wrap">
      <section className="card setup">
        <MovahLogo className="brand-logo" />
        <p className="tagline">A Movah está quase pronta.</p>
        <div className="notice">
          Ainda não dá para entrar por aqui. Tente de novo mais tarde.
        </div>
        <p>
          <Link className="btn" href="/local">Abrir o modo de teste</Link>
        </p>
        <p className="muted">
          No modo de teste você conhece as telas com exemplos, só neste aparelho.
          Nada ali é usuário, venda ou pagamento real.
        </p>
      </section>
    </main>
  );
}
