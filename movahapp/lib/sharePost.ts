"use client";

import { getSupabase } from "@/lib/supabase";

/**
 * Conta o compartilhamento uma vez por publicação nesta sessão:
 * copiar o link de novo (ou compartilhar de novo) continua funcionando,
 * mas não infla o contador a cada toque.
 * Devolve true se contou agora, false se já tinha contado; lança em
 * falha de rede/banco pra quem chama avisar sem fingir que contou.
 */
export async function countShareOnce(
  postId: string,
  userId: string,
  channel: "link" | "external",
): Promise<boolean> {
  const key = `movah-shared:${userId}:${postId}`;
  try {
    if (window.sessionStorage.getItem(key)) return false;
  } catch {
    // Sem armazenamento da sessão: conta normalmente.
  }
  const { error } = await getSupabase()
    .from("post_shares")
    .insert({ post_id: postId, user_id: userId, channel });
  if (error) throw error;
  try {
    window.sessionStorage.setItem(key, "1");
  } catch {
    // Contou; só não dá pra lembrar nesta sessão.
  }
  return true;
}
