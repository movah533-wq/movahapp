import { movahIconResponse } from "@/lib/movahIconPng";

/* Badge monocromático da Movah gerado por código: silhueta do M
   branca sobre transparente. O Android usa só o canal alfa no
   ícone pequeno da barra de status. */
export function GET(): Response {
  return movahIconResponse(192, "badge");
}
