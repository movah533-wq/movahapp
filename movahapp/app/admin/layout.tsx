import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Admin Movah — dashboard, usuários e rastreio",
  description: "Página profissional de administração da Movah: dashboard, usuários, conteúdo, programas, loja, pedidos, Pix, denúncias e auditoria.",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
