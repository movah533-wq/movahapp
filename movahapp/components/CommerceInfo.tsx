"use client";

/**
 * Blocos de confiança na compra (Lote 2), usados na loja, nos
 * programas, no carrinho e em Minhas compras:
 * - número oficial de vendas + nome esperado do recebedor do Pix
 *   com aviso anti-golpe, prazo e o que acontece depois de pagar;
 * - frete e prazos de preparação/entrega configurados no Admin;
 * - arrependimento de 7 dias e troca/devolução (CDC), coerente
 *   com os Termos de Uso;
 * - formulário de endereço com máscaras e UF válida.
 */

import { SellerIdentityBlock } from "@/components/LegalDocument";
import { Accordion } from "@/components/Accordion";
import { Icon } from "@/components/icons";
import {
  BRAZIL_UFS,
  formatCep,
  formatPhone,
  formatWhatsappNumber,
  isValidSalesWhatsapp,
  isWhatsappSalesActive,
  shippingRuleLabel,
} from "@/lib/commerce";
import { legalIdentityFromSettings } from "@/lib/legal";
import { formatDate, formatMoney } from "@/lib/supabase";
import type { PlatformSettings, ShippingAddress } from "@/lib/types";

export function PixTrustBlock({
  settings,
  amountCents,
  currency = "BRL",
  expiresAt,
  snapshotNumber,
  snapshotRecipient,
  awaitingReview = false,
  discountCents = 0,
  couponPending = false,
}: {
  settings: PlatformSettings | null;
  amountCents?: number;
  currency?: string;
  expiresAt?: string | null;
  /** Snapshot congelado da solicitação: vale mesmo com vendas desativadas. */
  snapshotNumber?: string | null;
  snapshotRecipient?: string | null;
  /** Comprador já avisou que pagou: sem prazo de expiração. */
  awaitingReview?: boolean;
  /** Desconto de cupom já aplicado no valor exibido (solicitação criada). */
  discountCents?: number;
  /** Cupom digitado, ainda não aplicado: o valor exibido é o de antes do cupom. */
  couponPending?: boolean;
}) {
  const number = isValidSalesWhatsapp(snapshotNumber)
    ? snapshotNumber
    : isWhatsappSalesActive(settings)
      ? settings?.sales_whatsapp_number
      : null;
  if (!number) return null;
  const recipient = snapshotRecipient?.trim()
    || (isWhatsappSalesActive(settings) ? settings?.pix_recipient_name?.trim() : undefined);
  const displayName = settings?.sales_whatsapp_display_name;
  return (
    <div className="notice pix-trust" role="note" aria-label="Compra segura pelo Pix">
      <p style={{ marginTop: 0 }}>
        <Icon name="shield" size={18} /> <strong>Confira antes de pagar (anti-golpe):</strong>
      </p>
      <ul className="pix-trust-list">
        <li>
          WhatsApp oficial de vendas da Movah:{" "}
          <strong>{formatWhatsappNumber(number)}</strong>
          {displayName ? <> ({displayName})</> : null}
          {snapshotNumber ? " (número registrado na sua solicitação)" : ""}.
        </li>
        {recipient ? (
          <li>
            No Pix, o nome do recebedor precisa ser{" "}
            <strong>{recipient}</strong>. Confira esse nome na tela do seu banco
            antes de confirmar.
          </li>
        ) : (
          <li>
            Confira na conversa oficial o nome do recebedor do Pix e compare com
            a tela do seu banco antes de confirmar.
          </li>
        )}
        <li>
          <strong>
            Só pague para este número{recipient ? " e este nome" : ""}. A Movah
            nunca pede Pix por outro número.
          </strong>{" "}
          Se alguém chamar de outro número se passando pela Movah, não pague e
          avise a gente pelo número oficial.
        </li>
        {amountCents !== undefined && (
          <li>
            {discountCents > 0 ? (
              <>
                Valor a pagar, já com o cupom:{" "}
                <strong>{formatMoney(amountCents, currency)}</strong>{" "}
                (desconto de {formatMoney(discountCents, currency)} aplicado).
                Pague exatamente esse valor.
              </>
            ) : couponPending ? (
              <>
                Valor antes do cupom:{" "}
                <strong>{formatMoney(amountCents, currency)}</strong>.
                Se o cupom valer, o desconto entra na solicitação e o Pix é
                pelo valor já com desconto — confira o total final na
                conversa antes de pagar.
              </>
            ) : (
              <>
                Valor desta compra: <strong>{formatMoney(amountCents, currency)}</strong>.
              </>
            )}
          </li>
        )}
      </ul>
      <Accordion
        title="Prazo e o que acontece depois de pagar"
        summary={awaitingReview
          ? "Você já avisou que pagou: sem expiração enquanto a Movah confere."
          : expiresAt
            ? <>Pague e avise até <strong>{formatDate(expiresAt)}</strong> (48 horas).</>
            : "Você tem 48 horas para concluir a conversa e o Pix."}
      >
        <ul className="pix-trust-list">
        <li>
          {awaitingReview
            ? <>Você já avisou que pagou: esta solicitação <strong>não expira</strong> enquanto aguarda a Movah conferir o Pix na conta.</>
            : expiresAt
              ? <>Prazo desta solicitação: pague e avise até <strong>{formatDate(expiresAt)}</strong> (48 horas). Depois disso ela expira e você pode fazer outra.</>
              : "Você tem 48 horas para concluir a conversa e o Pix; depois disso a solicitação expira e você pode fazer outra."}
        </li>
        <li>
          Depois de pagar, toque em <strong>“Já paguei”</strong> em Minhas
          compras e guarde o comprovante. A Movah confere o dinheiro na conta e
          só então confirma: programa é liberado ou pedido entra em preparação.
          Nada é liberado só pelo comprovante.
        </li>
        </ul>
        {settings?.pix_instructions && <p>{settings.pix_instructions}</p>}
      </Accordion>
    </div>
  );
}

export function ShippingInfoBlock({ settings }: { settings: PlatformSettings | null }) {
  const preparation = settings?.preparation_estimate_text?.trim();
  const delivery = settings?.delivery_estimate_text?.trim();
  const summary = (settings?.shipping_mode ?? "to_arrange") === "to_arrange"
    ? "Frete a combinar na conversa, antes do Pix."
    : `${shippingRuleLabel(settings)}.`;
  return (
    <section className="commerce-info" aria-label="Entrega e prazos">
      <Accordion
        title={<><Icon name="shop" size={18} /> Entrega e prazos</>}
        summary={summary}
      >
        <p style={{ margin: 0 }}>
          <strong>Entrega:</strong> {shippingRuleLabel(settings)}.
          {(settings?.shipping_mode ?? "to_arrange") === "to_arrange" && (
            <> O valor do frete é fechado com você na conversa <strong>antes</strong> de
            você pagar o Pix — você só paga sabendo o total final.</>
          )}
        </p>
        {preparation && <p style={{ margin: 0 }}>Preparação: {preparation}.</p>}
        {delivery && <p style={{ margin: 0 }}>Prazo de entrega: {delivery}.</p>}
        {!preparation && !delivery && (
          <p className="muted small" style={{ margin: 0 }}>
            O prazo de preparação e entrega é confirmado na conversa de vendas
            antes do pagamento.
          </p>
        )}
      </Accordion>
    </section>
  );
}

export function ConsumerRightsBlock({
  settings,
  showSeller = true,
}: {
  settings: PlatformSettings | null;
  showSeller?: boolean;
}) {
  const identity = legalIdentityFromSettings(settings);
  return (
    <section className="commerce-info" aria-label="Seus direitos na compra">
      <Accordion
        title={<><Icon name="receipt" size={18} /> Arrependimento, troca e devolução</>}
        summary={<>
          Desistência em até <strong>7 dias</strong>, valor de volta pelo Pix.
          {showSeller && identity.sellerLegalName
            ? <> Vendido por <strong>{identity.sellerLegalName}</strong>.</>
            : null}
        </>}
      >
      <ul className="pix-trust-list">
        <li>
          <strong>Arrependimento em 7 dias:</strong> como a compra é feita fora
          do estabelecimento (pelo aplicativo/WhatsApp), você pode desistir em
          até 7 dias corridos do recebimento do produto ou da contratação do
          programa, conforme o Código de Defesa do Consumidor. É só falar com a
          Movah no WhatsApp oficial de vendas
          {settings?.sales_whatsapp_number
            ? <> ({formatWhatsappNumber(settings.sales_whatsapp_number)})</>
            : null}{" "}
          ou pelo contato do vendedor abaixo.
        </li>
        <li>
          O valor pago é devolvido pelo mesmo meio (Pix). Produto físico precisa
          ser devolvido sem uso indevido; combinamos a devolução na conversa.
        </li>
        <li>
          <strong>Produto com defeito:</strong> vale a garantia do CDC — fale com
          a Movah assim que notar o problema para troca, conserto ou devolução
          do valor, conforme o caso.
        </li>
        <li>
          Enquanto a solicitação aguarda Pix, você mesmo pode{" "}
          <strong>cancelar em Minhas compras</strong>, sem custo.
        </li>
      </ul>
      {showSeller && (
        <SellerIdentityBlock identity={identity} showPendingNotice />
      )}
      <p className="muted small legal-links" style={{ margin: 0 }}>
        <a href="/termos" target="_blank" rel="noreferrer">Termos de Uso</a>
        <a href="/privacidade" target="_blank" rel="noreferrer">Privacidade</a>
      </p>
      </Accordion>
    </section>
  );
}

export function AddressFields({
  address,
  onChange,
  idPrefix,
}: {
  address: ShippingAddress;
  onChange: (address: ShippingAddress) => void;
  idPrefix: string;
}) {
  const set = (patch: Partial<ShippingAddress>) => onChange({ ...address, ...patch });
  return (
    <>
      <div className="form-row">
        <label htmlFor={`${idPrefix}-name`}>Nome de quem recebe
          <input
            id={`${idPrefix}-name`}
            required
            maxLength={160}
            autoComplete="name"
            value={address.recipient_name}
            onChange={(e) => set({ recipient_name: e.target.value })}
          />
        </label>
        <label htmlFor={`${idPrefix}-phone`}>Telefone/WhatsApp
          <input
            id={`${idPrefix}-phone`}
            required
            maxLength={20}
            inputMode="tel"
            autoComplete="tel"
            value={address.phone}
            onChange={(e) => set({ phone: formatPhone(e.target.value) })}
            placeholder="(11) 99999-9999"
          />
        </label>
      </div>
      <div className="form-row">
        <label htmlFor={`${idPrefix}-cep`}>CEP
          <input
            id={`${idPrefix}-cep`}
            required
            maxLength={9}
            inputMode="numeric"
            autoComplete="postal-code"
            value={address.postal_code}
            onChange={(e) => set({ postal_code: formatCep(e.target.value) })}
            placeholder="01310-100"
          />
        </label>
        <label htmlFor={`${idPrefix}-line`}>Rua/avenida
          <input
            id={`${idPrefix}-line`}
            required
            maxLength={160}
            autoComplete="street-address"
            value={address.address_line}
            onChange={(e) => set({ address_line: e.target.value })}
          />
        </label>
      </div>
      <div className="form-row">
        <label htmlFor={`${idPrefix}-number`}>Número
          <input
            id={`${idPrefix}-number`}
            required
            maxLength={160}
            value={address.address_number}
            onChange={(e) => set({ address_number: e.target.value })}
          />
        </label>
        <label htmlFor={`${idPrefix}-complement`}>Complemento (opcional)
          <input
            id={`${idPrefix}-complement`}
            maxLength={160}
            value={address.complement ?? ""}
            onChange={(e) => set({ complement: e.target.value })}
          />
        </label>
      </div>
      <div className="form-row">
        <label htmlFor={`${idPrefix}-neighborhood`}>Bairro
          <input
            id={`${idPrefix}-neighborhood`}
            required
            maxLength={160}
            value={address.neighborhood}
            onChange={(e) => set({ neighborhood: e.target.value })}
          />
        </label>
        <label htmlFor={`${idPrefix}-city`}>Cidade
          <input
            id={`${idPrefix}-city`}
            required
            maxLength={160}
            autoComplete="address-level2"
            value={address.city}
            onChange={(e) => set({ city: e.target.value })}
          />
        </label>
      </div>
      <label htmlFor={`${idPrefix}-state`}>Estado (UF)
        <select
          id={`${idPrefix}-state`}
          required
          value={address.state}
          onChange={(e) => set({ state: e.target.value })}
        >
          <option value="">Escolha a UF</option>
          {BRAZIL_UFS.map((uf) => (
            <option key={uf} value={uf}>{uf}</option>
          ))}
        </select>
      </label>
    </>
  );
}
