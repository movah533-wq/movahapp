import MovahLogo from "@/components/MovahLogo";

export default function SetupNotice() {
  return (
    <main className="auth-wrap">
      <section className="card setup">
        <MovahLogo className="brand-logo" />
        <p className="tagline">A Movah está quase pronta.</p>
        <div className="notice">
          Ainda não dá para entrar por aqui. Tente de novo mais tarde.
        </div>
      </section>
    </main>
  );
}
