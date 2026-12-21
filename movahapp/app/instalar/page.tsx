import type { Metadata } from "next";
import InstallApp from "@/components/InstallApp";

export const metadata: Metadata = {
  title: "Instalar a Movah",
  description:
    "Instale a Movah no Android ou no iPhone: evolução, treinos e comunidade fitness direto na tela inicial.",
};

export default function InstalarPage() {
  return <InstallApp />;
}
