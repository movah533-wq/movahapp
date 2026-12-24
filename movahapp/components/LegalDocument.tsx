import Link from "next/link";
import MovahLogo from "@/components/MovahLogo";
import { Accordion } from "@/components/Accordion";
import { LEGAL_UPDATED_LABEL, missingLegalIdentityFields, type LegalIdentity } from "@/lib/legal";

export type LegalDoc = "termos" | "privacidade" | "regras";

const TITLES: Record<LegalDoc, string> = {
  termos: "Termos de Uso",
  privacidade: "Política de Privacidade",
  regras: "Regras da Comunidade",
};

/** Identificação do vendedor/controlador, preenchida pelo dono no Admin. */
export function SellerIdentityBlock({ identity, showPendingNotice = true }: { identity: LegalIdentity; showPendingNotice?: boolean }) {
  const hasAny = Boolean(
    identity.sellerLegalName || identity.sellerDocument ||
    identity.sellerContactEmail || identity.sellerContactPhone || identity.sellerAddress,
  );
  if (!hasAny) {
    if (!showPendingNotice) return null;
    return (
      <div className="notice">
        A identificação completa do responsável pela Movah (nome/razão social,
        documento e endereço) está sendo atualizada nesta página. Enquanto isso,
        fale com a Movah pelo WhatsApp de vendas indicado na loja ou pelo
        suporte dentro do aplicativo. Não faça Pix para terceiros que se passem
        pela Movah.
      </div>
    );
  }
  const missing = missingLegalIdentityFields(identity)
    .filter((field) => !field.includes("DPO"));
  return (
    <>
    <ul className="legal-identity">
      {identity.sellerLegalName && <li><strong>Responsável:</strong> {identity.sellerLegalName}</li>}
      {identity.sellerDocument && <li><strong>Documento (CPF/CNPJ):</strong> {identity.sellerDocument}</li>}
      {identity.sellerAddress && <li><strong>Endereço:</strong> {identity.sellerAddress}</li>}
      {identity.sellerContactEmail && (
        <li><strong>E-mail de contato:</strong>{" "}
          <a href={`mailto:${identity.sellerContactEmail}`}>{identity.sellerContactEmail}</a></li>
      )}
      {identity.sellerContactPhone && <li><strong>Telefone/WhatsApp:</strong> {identity.sellerContactPhone}</li>}
    </ul>
    {showPendingNotice && missing.length > 0 && (
      <div className="notice">
        Identificação do vendedor ainda incompleta: falta {missing.join(", ")}.
        A Movah está completando esse cadastro; confira o número oficial e o
        nome do recebedor antes de qualquer Pix.
      </div>
    )}
    </>
  );
}

export function DpoBlock({ identity }: { identity: LegalIdentity }) {
  if (!identity.dpoContactEmail && !identity.dpoName) {
    return (
      <p>
        O contato direto do encarregado de dados (DPO) ainda não foi
        publicado nesta página — não prometa a si mesmo um e-mail que ainda
        não existe aqui. Enquanto isso, exerça seus direitos pelas opções
        dentro do aplicativo (exportar dados e excluir conta em
        Configurações) e pelo canal de contato da Movah indicado acima,
        quando ele estiver preenchido; se nenhum canal estiver publicado,
        use o WhatsApp de vendas indicado na loja.
      </p>
    );
  }
  return (
    <p>
      Encarregado de dados (DPO){identity.dpoName ? `: ${identity.dpoName}` : ""}.
      {identity.dpoContactEmail && (
        <> Contato: <a href={`mailto:${identity.dpoContactEmail}`}>{identity.dpoContactEmail}</a>.</>
      )}
    </p>
  );
}

function Termos({ identity }: { identity: LegalIdentity }) {
  return (
    <>
            <Accordion title="1. O que é a Movah">
      <p>
        A Movah é uma rede social de fitness, saúde e bem-estar: você publica
        fotos e vídeos, segue pessoas, conversa por mensagens, registra sua
        evolução corporal e pode comprar programas de treinamento e produtos
        fitness vendidos <strong>somente pela própria Movah</strong>. Usuários
        comuns não vendem produtos nem programas dentro da plataforma.
        Profissionais aprovados pela Movah (personal, nutricionista e outras
        especialidades) podem oferecer os próprios serviços na página deles,
        contratados pelo mesmo Pix manual (item 7).
      </p>
      <SellerIdentityBlock identity={identity} />

            </Accordion>      <Accordion title="2. Idade mínima: 18 anos">
      <p>
        A Movah é somente para maiores de 18 anos. No cadastro pedimos sua data
        de nascimento (guardada de forma privada, sem aparecer no perfil) e a
        declaração de maioridade. Se você tem menos de 18 anos, não crie conta.
        Contas de menores identificadas podem ser encerradas.
      </p>

            </Accordion>      <Accordion title="3. Sua conta">
      <ul>
        <li>Use dados verdadeiros e mantenha sua senha em segredo. Você responde pelo que acontece na sua conta.</li>
        <li>Não crie conta se passando por outra pessoa, nem use a conta de outra pessoa.</li>
        <li>Você pode entrar com e-mail e senha ou com sua conta Google.</li>
        <li>Você pode excluir sua conta a qualquer momento em Configurações (veja o item 9).</li>
      </ul>

            </Accordion>      <Accordion title="4. Seu conteúdo">
      <p>
        O conteúdo que você publica (fotos, vídeos, textos) continua sendo seu.
        Ao publicar, você autoriza a Movah a exibir, armazenar e transmitir esse
        conteúdo apenas para operar o serviço (mostrar no feed, para seguidores
        e conforme a privacidade que você escolheu). Não vendemos seu conteúdo.
        Você é responsável pelo que publica e garante que tem direito de
        publicar (inclusive imagem de outras pessoas que apareçam).
      </p>
      <p>
        Publicação comum no feed é <strong>temporária</strong>: fica visível por
        24 horas e depois é apagada automaticamente, junto com a mídia,
        comentários e curtidas dela. Publicar no Movah Play e publicação fixa no perfil
        são recursos para pessoas autorizadas pela administração da Movah.
        Stories também duram 24 horas.
      </p>

            </Accordion>      <Accordion title="5. Evolução e mensagens são privadas">
      <p>
        Sua linha de evolução (peso, medidas, notas e fotos) nasce privada:
        só você lê. Você pode compartilhar registro a registro com seguidores
        ou publicamente, se quiser — e, se seu perfil for privado, registro
        “público” continua só para seguidores aceitos enquanto o perfil
        estiver privado. Compartilhar mostra também título, anotação, peso e
        medidas daquele registro para quem pode ver. A administração e a moderação{" "}
        <strong>não leem sua evolução privada, suas mensagens privadas nem a prova privada das missões do Movah Game</strong>,
        nem mesmo quando há denúncia. Denúncia serve para a equipe avaliar o
        conteúdo público denunciado, remover o que quebra as regras e suspender
        contas quando necessário.
      </p>

            </Accordion>      <Accordion title="6. Regras de convivência">
      <p>
        Vale o que está nas <Link href="/regras">Regras da Comunidade</Link>:
        respeito, nada de assédio, ódio, golpe, spam, conteúdo ilegal ou
        promessa milagrosa de resultado. Quem quebra as regras pode ter o
        conteúdo removido e a conta suspensa ou encerrada, conforme a gravidade.
      </p>

            </Accordion>      <Accordion title="7. Programas, loja e Pix manual pelo WhatsApp">
      <ul>
        <li>Programas de treinamento e produtos da loja são vendidos só pela Movah, pelos preços exibidos no aplicativo.</li>
        <li>
          O pagamento hoje é <strong>Pix manual por conversa no WhatsApp de
          vendas da Movah</strong>: o aplicativo gera um código de solicitação
          com prazo de 48 horas, você conversa no WhatsApp, recebe a chave Pix,
          paga, avisa em Minhas compras tocando em “Já paguei” e aguarda a
          Movah conferir o dinheiro na conta e confirmar.
          Só depois da confirmação o programa é liberado ou o pedido entra em
          operação. Guarde seu comprovante.
        </li>
        <li>
          Antes de pagar, o aplicativo mostra o <strong>número oficial de
          vendas</strong> e o <strong>nome esperado do recebedor do Pix</strong>.
          Só pague para esse número e esse nome: a Movah nunca pede Pix por
          outro número. A Movah não é instituição de pagamento e não guarda
          dados de cartão.
        </li>
        <li>
          Enquanto a solicitação aguarda Pix, você pode cancelá-la em Minhas
          compras e corrigir o endereço de entrega do pedido. Para evitar
          abuso, há um limite de solicitações aguardando Pix por pessoa
          (mostrado no aplicativo quando atingido); solicitação vencida expira
          e libera a reserva de estoque.
        </li>
        <li>
          Na loja, a regra de frete (a combinar, valor fixo ou grátis) e os
          prazos de preparação/entrega aparecem antes de fechar o pedido. Se o
          frete for a combinar, o valor é fechado na conversa{" "}
          <strong>antes</strong> do pagamento — você só paga sabendo o total
          final. O estoque fica reservado durante o prazo da solicitação e só
          é baixado após a confirmação do Pix.
        </li>
        <li>
          Programa confirmado dá <strong>acesso sem prazo definido
          (vitalício)</strong>, sem mensalidade, enquanto sua conta existir e o
          programa estiver na Movah; a duração em dias exibida no programa é a
          do conteúdo de treino, não a do acesso.
        </li>
        <li>
          <strong>Serviços de profissionais aprovados:</strong> quem tem página de
          profissional aprovada pela Movah cadastra os próprios serviços com
          preço e responde pelo atendimento. A contratação usa o mesmo Pix
          manual pelo WhatsApp de vendas da Movah, com código e prazo de 48
          horas; a Movah pode ficar com uma comissão combinada sobre a venda
          confirmada. O selo mostra a especialidade aprovada; o registro
          profissional exibido foi informado pela própria pessoa. Nenhum
          serviço promete resultado de saúde nem substitui diagnóstico ou
          tratamento médico.
        </li>
        <li>
          <strong>Arrependimento (Código de Defesa do Consumidor):</strong> em
          compras feitas fora do estabelecimento, você pode desistir em até 7
          dias corridos do recebimento do produto ou da contratação, pelo
          WhatsApp de vendas ou pelo e-mail de contato. O valor pago é
          devolvido pelo mesmo meio (Pix), observada a devolução do produto
          físico sem uso indevido, combinada na conversa. Produto com defeito
          segue as regras de garantia do CDC (troca, conserto ou devolução do
          valor, conforme o caso).
        </li>
        <li>
          Programas de treino e suplementos <strong>não prometem
          resultado</strong> e não substituem acompanhamento médico ou de
          profissional de educação física/nutrição. Resultados variam de pessoa
          para pessoa. Pare o exercício se sentir dor e procure um profissional
          de saúde. Suplemento não é medicamento: leia o rótulo.
        </li>
      </ul>

            </Accordion>      <Accordion title="8. Suspensão e encerramento pela Movah">
      <p>
        Podemos suspender ou encerrar contas que quebrem estes termos ou as
        regras da comunidade, ou por exigência legal. Compras já pagas e não
        entregues são tratadas conforme o CDC (entrega ou devolução do valor).
      </p>

            </Accordion>      <Accordion title="9. Excluir sua conta">
      <p>
        Em Configurações você exclui sua conta de forma definitiva: perfil,
        publicações, evolução, dados de saúde, mensagens e mídias são apagados. Pedidos e
        pagamentos que a lei obriga guardar (obrigação fiscal/contábil) ficam
        apenas como registro anonimizado de venda — sem seu nome, endereço ou
        vínculo com você. A exclusão é irreversível.
      </p>

            </Accordion>      <Accordion title="10. Disponibilidade e mudanças">
      <p>
        Trabalhamos para manter a Movah no ar, mas o serviço pode passar por
        manutenção ou falhas dos provedores. Se estes termos mudarem de forma
        relevante, publicamos a nova versão nesta página e pedimos novo aceite
        no aplicativo. Vale a lei brasileira; disputas de consumo podem ser
        levadas ao foro do seu domicílio, como manda o CDC.
      </p>      </Accordion>
    </>
  );
}

function Privacidade({ identity }: { identity: LegalIdentity }) {
  return (
    <>
            <Accordion title="Quem trata seus dados">
      <p>A Movah é a controladora dos dados tratados no aplicativo:</p>
      <SellerIdentityBlock identity={identity} />
      <DpoBlock identity={identity} />

            </Accordion>      <Accordion title="Quais dados coletamos e para quê">
      <ul>
        <li><strong>Cadastro e conta:</strong> nome, nome de usuário, e-mail, data de nascimento (privada, para confirmar maioridade e, quando uma oferta é destinada a uma faixa de idade, para saber se ela é para você) e aceite destes documentos. Base: execução do contrato e obrigação legal.</li>
        <li><strong>Perfil e conteúdo:</strong> foto, bio, publicações, comentários, curtidas, seguidores e stories e publicações temporárias do feed (apagados após 24 horas). Base: execução do contrato.</li>
        <li>
          <strong>Evolução corporal (dado de saúde, sensível na LGPD):</strong>{" "}
          peso, medidas, notas e fotos que você registra. É privada por padrão
          e a administração não lê registro privado. Só compartilhamos o que
          você marcar como compartilhado, com quem você escolher. Base: seu
          consentimento ao registrar/compartilhar, revogável apagando o registro
          ou voltando a visibilidade para privada.
        </li>
        <li>
          <strong>Área Saúde (dado de saúde, sensível na LGPD):</strong>{" "}
          somente se você aceitar o consentimento específico dentro da área
          Saúde. Guardamos altura, idade, sexo usado na fórmula, meta de água,
          nível de atividade, objetivo, registros de água e sessões de vácuo,
          em tabelas privadas próprias, fora do perfil público. Só você vê: a
          administração não lê seus dados de saúde individuais, nem pelo painel,
          nem pela API, e não usamos dado de saúde para propaganda. Base: seu
          consentimento específico, revogável em Configurações ou na própria
          área Saúde (revogar para a coleta na hora; você escolhe apagar ou
          manter o que já foi guardado). Você também pode apagar os dados de
          saúde sem excluir a conta, e a exportação dos seus dados inclui a Saúde.
        </li>
        <li>
          <strong>Ofertas oficiais da Movah:</strong> desafios, programas e
          produtos da própria Movah podem aparecer em anúncios e banners
          identificados como oficiais/patrocinados. Para mostrar ofertas mais
          certas, usamos somente o sexo que você informar se quiser nas
          configurações (pode deixar em branco ou apagar depois), a faixa de
          idade da sua data de nascimento e os seus cliques nessas ofertas
          dentro da Movah. Nunca usamos evolução, peso, medidas ou dados da
          área Saúde para propaganda. Fechar um anúncio espaça aquele anúncio;
          os avisos no aparelho continuam dependendo da permissão que você
          der no aparelho.
        </li>
        <li><strong>Mensagens:</strong> conteúdo das conversas, visível só para os participantes. A administração não lê sua caixa de mensagens.</li>
        <li>
          <strong>Movah Game:</strong> missões que você aceita, pontos, nível e a
          prova que você enviar (foto e/ou texto). A prova nasce privada — só
          você vê, nem a administração — e só aparece no seu perfil e no feed
          de quem te segue se você escolher mostrar. Foto e texto da prova são
          apagados depois de 30 dias; os pontos e o registro da missão ficam
          enquanto sua conta existir. Nível e pontos aparecem no seu perfil e
          no ranking entre amigos, respeitando perfil privado e bloqueio.
          Base: execução do contrato e, para mostrar a prova, sua escolha.
        </li>
        <li>
          <strong>Presença no aplicativo:</strong> enquanto você usa a Movah,
          uma bolinha verde pode mostrar que você está online e, se você
          estiver ouvindo música/podcast ou assistindo ao Movah Play, o selo
          da sua foto pode mostrar o que está tocando naquele momento. É só o
          agora, com validade de segundos: fechou, saiu ou pausou, some. Não
          mostramos horário de última vez nem guardamos histórico do que você
          ouviu. Perfil privado só mostra presença para seguidores aceitos, e
          pessoa bloqueada nunca vê. Você desliga cada presença nas
          configurações; desligando o online, você também não vê quem está
          online. Base: execução do contrato, com a sua escolha nas
          configurações valendo a qualquer momento.
        </li>
        <li><strong>Compras:</strong> pedidos, itens, endereço de entrega (inclusive correções feitas por você enquanto o pedido aguarda Pix), código da solicitação, status do Pix manual e o aviso “já paguei”, quando você o envia. O comprovante e a conversa ficam no WhatsApp. Base: execução do contrato e obrigação fiscal/contábil.</li>
        <li><strong>Página de profissional (se você solicitar):</strong> especialidade, texto sobre seu trabalho, foto, registro profissional informado por você, forma e local de atendimento e serviços com preço. Aprovada, a página aparece para quem pode ver seu perfil (perfil privado: só seguidores aceitos). Vendas dos seus serviços e a comissão da Movah ficam registradas para a administração. Base: execução do contrato e obrigação fiscal/contábil.</li>
        <li><strong>Uso e segurança:</strong> registros técnicos dos provedores (acesso, erros) para operar e proteger o serviço. Notificações lidas são removidas automaticamente após 30 minutos.</li>
        <li>
          <strong>Avisos no aparelho (push), só se você ativar:</strong> guardamos
          o endereço de envio do seu navegador/aparelho, as chaves técnicas
          desse envio e o modelo do aparelho/navegador, para mandar aviso de
          mensagem, curtida, comentário e compra. O conteúdo do aviso passa
          pelo serviço de push do seu aparelho (Google, Apple ou Mozilla,
          conforme o navegador). Você desativa quando quiser nas configurações
          do aparelho ou da Movah; desativar apaga esse cadastro, e excluir a
          conta também apaga. As chaves de envio nunca vão na exportação dos
          seus dados.
        </li>
      </ul>
      <p>Não vendemos seus dados pessoais e não usamos seus dados de saúde para propaganda.</p>

            </Accordion>      <Accordion title="Com quem compartilhamos (operadores)">
      <ul>
        <li><strong>Supabase</strong> — banco de dados, login e armazenamento de mídias.</li>
        <li><strong>Vercel</strong> — hospedagem do aplicativo.</li>
        <li><strong>Google</strong> — apenas se você entrar com sua conta Google.</li>
        <li><strong>WhatsApp (Meta)</strong> — a conversa de vendas que você inicia para pagar por Pix.</li>
        <li><strong>Serviços de aviso no aparelho (Google, Apple e Mozilla)</strong> — só se você ativar os avisos: eles entregam a notificação no seu aparelho, sem ler suas mensagens privadas (o aviso leva só o resumo que aparece na tela).</li>
      </ul>
      <p>
        Esses provedores podem processar dados fora do Brasil, com as
        salvaguardas previstas na LGPD e nos contratos deles. Também podemos
        compartilhar dados quando a lei ou uma ordem judicial exigir.
      </p>

            </Accordion>      <Accordion title="Por quanto tempo guardamos">
      <ul>
        <li>Dados da conta e do conteúdo fixo: enquanto sua conta existir. Publicação temporária do feed e story são apagados automaticamente após 24 horas (conteúdo e mídia).</li>
        <li>Ao excluir a conta: perfil, conteúdo, evolução, dados de saúde, mensagens e mídias são apagados; pedidos/pagamentos ficam anonimizados pelo prazo de obrigação fiscal/contábil (em regra, 5 anos).</li>
        <li>Cópias de segurança dos provedores giram por período limitado e depois são substituídas.</li>
        <li>Denúncias e registros de moderação podem ficar pelo tempo necessário para segurança da comunidade e defesa de direitos, sem expor sua evolução ou mensagens privadas.</li>
        <li>Avisos no aparelho (push): o cadastro do aparelho fica enquanto os avisos estiverem ativados; desativar ou excluir a conta apaga. Notificação lida some em 30 minutos; não lida fica até você ler ou excluir a conta.</li>
        <li>Saúde e evolução: ficam enquanto você mantiver (evolução privada e Saúde são suas; apagar nas telas próprias remove de verdade, inclusive a foto da evolução). Revogar a Saúde para a coleta na hora; o que já estava guardado só sai se você mandar apagar.</li>
        <li>Movah Game: foto e texto da prova da missão são apagados após 30 dias (a limpeza roda quando você abre o Movah Game); pontos, nível e o registro da missão ficam enquanto sua conta existir e são apagados ao excluir a conta.</li>
        <li>Mensagem apagada só pra você sai da sua tela na hora; mensagem apagada pra todos vira um aviso de “mensagem apagada” na conversa, sem o conteúdo nem a mídia.</li>
      </ul>

            </Accordion>      <Accordion title="Seus direitos (LGPD)">
      <p>
        Você pode confirmar se tratamos seus dados, acessar, corrigir, pedir
        anonimização ou eliminação, pedir portabilidade, saber com quem
        compartilhamos e revogar consentimento. No aplicativo você já pode{" "}
        <strong>exportar seus dados</strong> e <strong>excluir sua conta</strong>{" "}
        em Configurações. Para os demais pedidos, use o canal indicado no
        começo desta política (encarregado, quando publicado, ou o contato
        da Movah). Você também pode reclamar à ANPD (Autoridade Nacional de
        Proteção de Dados).
      </p>

            </Accordion>      <Accordion title="Segurança e idade mínima">
      <p>
        Usamos controle de acesso por usuário no banco (cada um só lê o que
        pode), conexão criptografada e acesso administrativo restrito. Nenhum
        sistema é 100% seguro: use senha forte e não compartilhe sua conta.
        A Movah é somente para maiores de 18 anos; não coletamos dados de
        menores de forma intencional.
      </p>

            </Accordion>      <Accordion title="Cookies e armazenamento no aparelho">
      <p>
        Guardamos no seu aparelho o necessário para manter você logado e suas
        preferências (por exemplo, sons de notificação). Não usamos rastreamento
        publicitário de terceiros no aplicativo hoje. Se isso mudar, esta
        política será atualizada e o aceite pedido de novo.
      </p>

            </Accordion>      <Accordion title="Mudanças nesta política">
      <p>
        Se algo relevante mudar, publicamos a nova versão aqui com a data e
        pedimos novo aceite no aplicativo.
      </p>      </Accordion>
    </>
  );
}

function Regras() {
  return (
    <>
      <p>
        A Movah é uma comunidade de treino, saúde e bem-estar. Estas regras
        valem para publicações, comentários, stories, vídeos, mensagens e perfil.
      </p>
            <Accordion title="Respeito sempre">
      <ul>
        <li>Sem assédio, ameaça, humilhação, discurso de ódio ou discriminação.</li>
        <li>Sem expor dados pessoais de outras pessoas (telefone, endereço, documentos) sem permissão.</li>
        <li>Sem se passar por outra pessoa, pela Movah ou por profissional de saúde que você não é.</li>
      </ul>
            </Accordion>      <Accordion title="Saúde com responsabilidade">
      <ul>
        <li>Sem promessa milagrosa, antes/depois enganoso ou garantia de resultado.</li>
        <li>Sem incentivar transtorno alimentar, jejum perigoso, desafio arriscado ou uso de anabolizantes e substâncias ilícitas.</li>
        <li>Sem diagnosticar, prescrever ou vender tratamento. Compartilhar sua experiência é bem-vindo; orientação de saúde é com profissional habilitado.</li>
        <li>Propaganda de suplemento deve ser verdadeira e sem promessa de cura.</li>
      </ul>
            </Accordion>      <Accordion title="Conteúdo proibido">
      <ul>
        <li>Qualquer conteúdo sexual envolvendo menores: tolerância zero, conta encerrada e denúncia às autoridades.</li>
        <li>Pornografia explícita. Foto de treino/evolução com roupa adequada é bem-vinda.</li>
        <li>Violência, apologia a crime, venda de produtos ilícitos e golpe financeiro.</li>
        <li>Spam, corrente, robô de engajamento e venda por fora se passando pela loja oficial. Na Movah, só a Movah vende produtos e programas; serviço só na página de profissional aprovado, sem promessa de resultado.</li>
        <li>Conteúdo que viola direito autoral ou imagem de terceiros sem autorização.</li>
      </ul>
            </Accordion>      <Accordion title="Denúncia e moderação">
      <p>
        Viu algo errado? Use o botão de denunciar na publicação, comentário,
        story ou perfil. A equipe avalia o conteúdo público denunciado e pode
        remover o conteúdo, avisar, suspender ou encerrar a conta, conforme a
        gravidade e a repetição. A moderação não lê sua evolução privada nem
        suas mensagens privadas. Se sua conta for punida e você discordar,
        fale com a Movah pelo canal de contato dos{" "}
        <Link href="/termos">Termos de Uso</Link> para pedir revisão.
      </p>      </Accordion>
    </>
  );
}

export default function LegalDocument({
  doc,
  identity,
}: {
  doc: LegalDoc;
  identity: LegalIdentity;
}) {
  return (
    <main className="legal-wrap">
      <section className="card panel legal-card">
        <MovahLogo className="brand-logo" />
        <h1>{TITLES[doc]}</h1>
        <p className="muted">Versão de {LEGAL_UPDATED_LABEL} · Movah — fitness, saúde e bem-estar</p>
        <nav className="legal-nav" aria-label="Documentos legais">
          <Link href="/termos" aria-current={doc === "termos" ? "page" : undefined}>Termos de Uso</Link>
          <Link href="/privacidade" aria-current={doc === "privacidade" ? "page" : undefined}>Privacidade</Link>
          <Link href="/regras" aria-current={doc === "regras" ? "page" : undefined}>Regras da Comunidade</Link>
          <Link href="/">Voltar para a Movah</Link>
        </nav>
        <div className="legal-body">
          {doc === "termos" && <Termos identity={identity} />}
          {doc === "privacidade" && <Privacidade identity={identity} />}
          {doc === "regras" && <Regras />}
        </div>
      </section>
    </main>
  );
}
