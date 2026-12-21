import { movahIconResponse } from "@/lib/movahIconPng";

/* Ícone oficial da Movah (M em degradê no quadrado preto), 192x192,
   gerado por código pra não depender de binário no repositório. */
export function GET(): Response {
  return movahIconResponse(192, "color");
}
