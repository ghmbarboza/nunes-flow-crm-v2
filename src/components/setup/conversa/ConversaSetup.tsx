import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { SetupStepKey } from "@/hooks/useSetup";
import { medirSimbolo, movimentoReduzido, rolarAteEMedir, useVooSimbolo } from "@/components/via/simbolo";
import { CabecalhoConversa } from "@/components/conversa/CabecalhoConversa";
import { Compositor } from "@/components/conversa/Compositor";
import { ListaDeMensagens } from "@/components/conversa/ListaDeMensagens";
import { PainelSaber, type SituacaoDoItem } from "@/components/conversa/PainelSaber";
import { ID_AVATAR_CHAT, ID_PAINEL_CHAT, s } from "@/components/conversa/estilos";
import type { ConteudoRico } from "./dialogo";
import { etapaFechada, primeiroNome, type ParteDaConversa } from "./roteiro";
import { SKIPPED_PREFIX } from "@/hooks/useSetup";
import { crmAprovado } from "@/components/setup/dados/marcas";
import { lerModelo } from "@/lib/modeloDoCRM";
import { useConversa } from "./useConversa";
import { ChaveNaConversa } from "./ChaveNaConversa";
import { useTemporizadores } from "./temporizadores";

/**
 * A conversa do onboarding: o chat à esquerda e, à direita, o painel "O que eu
 * já sei". Responder é sempre escrever: o campo da base, Enter ou o botão
 * redondo. O motor (useConversa) fala, pergunta e grava; esta tela só mostra.
 *
 * Coreografia: vindo do despertar com o símbolo em trânsito, o chat nasce
 * fechado num círculo na posição do avatar, o símbolo voa até lá, e o chat abre
 * a partir do avatar; só então a conversa começa. No fim, o chat se recolhe no
 * avatar, o símbolo pousa ali "carregando" e a tela segue para a fase seguinte. Com
 * movimento reduzido (ou sem símbolo em trânsito), nada disso: aparece aberto e
 * sai direto.
 */

/** Mira 60 ms, voo até o avatar 860 ms, abertura do chat 660 ms, recolhimento 520 ms. */
const TEMPOS_CONVERSA = { mira: 60, voo: 860, abre: 660, fecha: 520 } as const;

/** espera: o símbolo voa até o avatar · abrindo: o chat abre dele · fechando: recolhe antes do preparo. */
type FaseChat = "espera" | "abrindo" | "aberto" | "fechando";

/** As cinco partes do painel, na ordem do onboarding: o negócio, o CRM planejado e a atendente. */
const PARTES_DA_CONVERSA: { etapa: SetupStepKey; rotulo: string }[] = [
  { etapa: "voce", rotulo: "Você" },
  { etapa: "empresa", rotulo: "Empresa" },
  { etapa: "publico", rotulo: "Público" },
  { etapa: "pipeline", rotulo: "Seu CRM" },
  { etapa: "ia", rotulo: "Atendente" },
];
const TOTAL = PARTES_DA_CONVERSA.length;

/**
 * O que cada visita pergunta, na ordem em que pergunta: é só isso que a
 * contagem "Pergunta N de M" conta. Na da atendente, o funil (Seu CRM) só
 * quando a etapa ainda está aberta, e ele vem depois da atendente.
 */
const ETAPAS_DA_VISITA: Record<ParteDaConversa, SetupStepKey[]> = {
  negocio: ["voce", "empresa", "publico"],
  atendente: ["ia", "pipeline"],
};

/** Posição do avatar dentro do painel: o centro do círculo que abre e fecha o chat. */
function origemNoPainel(): string | null {
  const a = medirSimbolo(ID_AVATAR_CHAT);
  const painel = typeof document !== "undefined" ? document.getElementById(ID_PAINEL_CHAT) : null;
  if (!a || !painel) return null;
  const r = painel.getBoundingClientRect();
  return `${Math.round(a.x - r.left)}px ${Math.round(a.y - r.top)}px`;
}

/** Conteúdo além de texto num balão da assistente: o valor para copiar, o QR, o andamento, o link. */
function Conteudo({ conteudo }: { conteudo: ConteudoRico }) {
  switch (conteudo.tipo) {
    case "codigo":
      return (
        <div className={`${s.bolha} ${s.rico}`} data-testid="conversa-codigo">
          <p className={s.ricoRotulo}>{conteudo.rotulo}</p>
          {/* Um toque seleciona tudo: copiar é Ctrl+C, não um botão. */}
          <span className={s.valor}>{conteudo.valor}</span>
        </div>
      );
    case "qr":
      return (
        <div className={`${s.bolha} ${s.rico} ${s.qr}`} data-testid="conversa-qr" data-estado={conteudo.estado}>
          <p className={s.qrTitulo}>
            {conteudo.estado === "conectado" ? "WhatsApp conectado" : conteudo.estado === "expirado" ? "Código expirado" : "Escaneie no WhatsApp"}
          </p>
          <img
            src={conteudo.imagem.startsWith("data:") ? conteudo.imagem : `data:image/png;base64,${conteudo.imagem}`}
            alt="QR Code para parear o WhatsApp"
            data-apagado={conteudo.estado === "aguardando" ? undefined : ""}
          />
          {conteudo.estado === "aguardando" && <p className={s.ricoRotulo}>Aguardando pareamento…</p>}
          {conteudo.detalhe && <p className={s.ricoRotulo}>{conteudo.detalhe}</p>}
        </div>
      );
    case "andamento":
      return <p className={`${s.bolha} ${s.texto}`} data-testid="conversa-andamento">{conteudo.texto}</p>;
    case "link":
      return (
        <p className={`${s.bolha} ${s.texto}`}>
          <a href={conteudo.url} target="_blank" rel="noopener noreferrer" className={s.link} data-testid="conversa-link">
            {conteudo.rotulo}
          </a>
        </p>
      );
    default:
      return null;
  }
}

export interface PropsConversaSetup {
  onTerminar: () => void;
  atraso?: number;
  /** A visita em curso: a do negócio (antes do CRM planejado) ou a da atendente (depois dos dados). */
  parte: ParteDaConversa;
  /** A fase abriu numa reabertura do onboarding, não vinda da fase anterior. */
  retomada?: boolean;
  /** A pessoa voltou a esta parte pelo "Voltar" da barra: mostra o que está guardado e deixa mudar. */
  revisao?: boolean;
}

export function ConversaSetup({ onTerminar, atraso, parte, retomada, revisao = false }: PropsConversaSetup) {
  const voo = useVooSimbolo();
  const vooRef = useRef(voo);
  vooRef.current = voo;
  const t = useTemporizadores();
  const [chat, setChat] = useState<FaseChat>(() => (voo.ativo && !movimentoReduzido() ? "espera" : "aberto"));
  const [origem, setOrigem] = useState("40px 36px");

  // A saída é desta tela (o chat se recolhe antes); o motor só avisa que acabou.
  const terminarRef = useRef(onTerminar);
  terminarRef.current = onTerminar;
  const saindo = useRef(false);
  const sairRef = useRef<() => void>(() => {});
  sairRef.current = () => {
    if (saindo.current) return;
    saindo.current = true;
    if (movimentoReduzido()) { terminarRef.current(); return; }
    const rodada = t.geracao();
    void (async () => {
      await rolarAteEMedir(ID_AVATAR_CHAT);
      if (t.geracao() !== rodada) return;
      const o = origemNoPainel();
      if (o) setOrigem(o);
      setChat("fechando");
      t.depois(() => {
        // Mede de novo na hora de pousar: se algo rolou durante o recolhimento, o ponto não fica velho.
        const avatar = medirSimbolo(ID_AVATAR_CHAT);
        if (avatar) vooRef.current.pousar(avatar, "carregando");
        terminarRef.current();
      }, TEMPOS_CONVERSA.fecha);
    })();
  };

  const conversa = useConversa({ onTerminar: () => sairRef.current(), atraso, iniciar: chat === "aberto", parte, retomada, revisao });
  const { carregando, mensagens, turnoAtual, pergunta, digitando, ocupado, encerrada, ctx } = conversa;

  // A chegada: o símbolo em trânsito pousa no avatar e o chat abre a partir dele.
  useEffect(() => {
    if (!vooRef.current.ativo) return;
    if (movimentoReduzido()) { vooRef.current.soltar(); return; }
    const rodada = t.geracao();
    t.depois(() => {
      void (async () => {
        // Mede só depois de trazer o avatar para a vista e a rolagem parar.
        const alvo = await rolarAteEMedir(ID_AVATAR_CHAT);
        if (t.geracao() !== rodada) return;
        if (!alvo) {
          vooRef.current.soltar();
          setChat("aberto");
          return;
        }
        const o = origemNoPainel();
        if (o) setOrigem(o);
        await vooRef.current.voar(alvo, { duracaoMs: TEMPOS_CONVERSA.voo, estado: "acordada" });
        if (t.geracao() !== rodada) return;
        // O símbolo some enquanto a foto aparece no lugar (a troca leva ~240 ms).
        vooRef.current.soltar({ desvanecer: true });
        setChat("abrindo");
        t.depois(() => setChat("aberto"), TEMPOS_CONVERSA.abre);
      })();
    }, TEMPOS_CONVERSA.mira);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Entre uma resposta e a próxima pergunta, a parte atual segue apontada em vez de piscar.
  const [etapaAtual, setEtapaAtual] = useState<SetupStepKey | null>(null);
  useEffect(() => { if (turnoAtual) setEtapaAtual(turnoAtual.etapa); }, [turnoAtual]);

  // O que ela já sabe: as partes fechadas e, com o nome vindo do cadastro, "Você"
  // (a conversa não pergunta o nome que já tem).
  const sabeONome = !!primeiroNome(ctx.respostas["voce.nome"] ?? ctx.perfil?.full_name);
  const fechadasNoBanco = PARTES_DA_CONVERSA.filter((p) => etapaFechada(ctx.concluidas, p.etapa)).map((p) => p.etapa);
  const fechadas = PARTES_DA_CONVERSA.filter((p) => fechadasNoBanco.includes(p.etapa) || (p.etapa === "voce" && sabeONome)).map((p) => p.etapa);

  // No painel, "Seu CRM" é o CRM aprovado (`crmAprovado`), não a etapa do funil:
  // o funil do setor que esta parte aplica para quem seguiu sem guardar o modelo
  // não é o CRM planejado. Quem aprovou e viu só o último passo falhar tem o
  // modelo guardado: conta, assim que o funil fecha. A contagem da visita segue
  // pelas etapas.
  const temModelo = lerModelo(ctx.org?.crm_model) !== null;
  const aprendidaNoBanco = (etapa: SetupStepKey) =>
    etapa === "pipeline" ? crmAprovado(ctx.concluidas, temModelo) : fechadasNoBanco.includes(etapa);
  const aprendidasNoBanco = PARTES_DA_CONVERSA.filter((p) => aprendidaNoBanco(p.etapa)).map((p) => p.etapa);
  const aprendidas = PARTES_DA_CONVERSA.filter((p) => aprendidasNoBanco.includes(p.etapa) || (p.etapa === "voce" && sabeONome)).map((p) => p.etapa);

  // A contagem começa na 1ª pergunta feita: o que já se sabia ao abrir não conta.
  const [sabidasAoAbrir, setSabidasAoAbrir] = useState<SetupStepKey[] | null>(null);
  useEffect(() => {
    if (!carregando && sabidasAoAbrir === null) setSabidasAoAbrir(fechadas);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregando]);

  // "Acabei de aprender": a última parte que fechou (na retomada, a última já
  // fechada). O nome do cadastro não conta: ela não acabou de aprender isso.
  const chaveAprendidas = aprendidasNoBanco.join(",");
  const anteriores = useRef<SetupStepKey[]>([]);
  const [ultimo, setUltimo] = useState<SetupStepKey | null>(null);
  useEffect(() => {
    const novas = aprendidasNoBanco.filter((e) => !anteriores.current.includes(e));
    anteriores.current = aprendidasNoBanco;
    if (novas.length) setUltimo(novas[novas.length - 1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveAprendidas]);

  const trabalhando = ocupado && !pergunta && !digitando && !encerrada && mensagens.length > 0;
  const escrevendo = digitando || trabalhando;
  const aPerguntar = ETAPAS_DA_VISITA[parte].filter((e) => !(sabidasAoAbrir ?? fechadas).includes(e));
  const totalDaVez = Math.max(aPerguntar.length, 1);
  const indiceAtual = etapaAtual ? aPerguntar.indexOf(etapaAtual) : -1;
  const aprendidasDaVez = fechadas.filter((e) => aPerguntar.includes(e)).length;
  const numeroAtual = Math.min(indiceAtual >= 0 ? indiceAtual + 1 : aprendidasDaVez + 1, totalDaVez);
  // A visita do negócio é a primeira parte: a conversa volta depois dos dados. Na revisão (o
  // "Voltar" da barra), tudo já foi respondido: não há "Pergunta N de M".
  const completa = revisao ? "Revisão feita" : parte === "negocio" ? "Primeira parte completa" : "Conversa completa";
  const contador = encerrada ? completa : revisao ? "Revisão" : `Pergunta ${numeroAtual} de ${totalDaVez}`;
  // Depois do negócio vem o CRM planejado. Depois da atendente, o canal; só vai
  // direto ao preparo quem já fechou o canal. Da revisão, volta para onde a pessoa estava.
  const proximo = revisao
    ? "pronta para seguir"
    : parte === "negocio"
      ? "pronta para montar o seu CRM"
      : etapaFechada(ctx.concluidas, "canal") ? "pronta para preparar" : "pronta para o canal";
  const estado = escrevendo ? "digitando…" : encerrada ? proximo : "online";
  const rotuloUltimo = ultimo ? PARTES_DA_CONVERSA.find((p) => p.etapa === ultimo)?.rotulo : null;

  // "Seu CRM" nunca é perguntado aqui (é a tela do modelo): o funil não o põe em "Perguntando agora…".
  const situacao = (etapa: SetupStepKey): SituacaoDoItem =>
    aprendidas.includes(etapa) ? "feito" : etapa === etapaAtual && etapa !== "pipeline" && !encerrada ? "atual" : "pendente";
  const textoDaSituacao = (etapa: SetupStepKey, sit: SituacaoDoItem) =>
    sit === "feito"
      ? (ctx.concluidas.includes(`${SKIPPED_PREFIX}${etapa}`) && !ctx.concluidas.includes(etapa) ? "Fica para depois" : "Aprendido")
      : sit === "atual" ? "Perguntando agora…" : "Ainda não sei";

  return (
    <section className={s.pagina} data-identidade="via" data-testid="conversa" aria-labelledby="conversa-titulo">
      <h1 id="conversa-titulo" className={s.sr}>Conversa com a assistente</h1>
      <div className={s.grade}>
        {/* O painel vem antes do chat no DOM: no celular ele fica em cima, e a ordem do Tab segue a da tela. */}
        <PainelSaber
          oculto={chat !== "aberto"}
          feitos={aprendidas.length}
          total={TOTAL}
          ultimo={
            rotuloUltimo
              ? `Acabei de aprender · ${rotuloUltimo}`
              : aprendidas.length
                ? `Já sei · ${PARTES_DA_CONVERSA.filter((p) => aprendidas.includes(p.etapa)).map((p) => p.rotulo).join(", ")}`
                : "Ainda não aprendi nada"
          }
          itens={PARTES_DA_CONVERSA.map((p) => {
            const sit = situacao(p.etapa);
            return { chave: p.etapa, rotulo: p.rotulo, situacao: sit, estado: textoDaSituacao(p.etapa, sit) };
          })}
        />

        <div
          id={ID_PAINEL_CHAT}
          className={s.painel}
          data-chat={chat}
          data-testid="conversa-chat"
          style={{ "--o": origem } as CSSProperties}
        >
          <CabecalhoConversa
            estado={estado}
            escrevendo={escrevendo}
            contador={contador}
            fim={encerrada}
            avatarOculto={chat === "espera"}
          />

          <div className={s.corpo} data-testid="setup-conversa">
            <ListaDeMensagens
              mensagens={mensagens}
              carregando={carregando}
              escrevendo={escrevendo}
              testidCarregando="setup-step-loading"
              renderConteudo={(m) => (m.conteudo ? <Conteudo conteudo={m.conteudo} /> : null)}
            />

            <div className={s.base} data-testid={turnoAtual ? `setup-step-${turnoAtual.etapa}` : "setup-step-aguardando"}>
              <Compositor
                key={pergunta?.chave ?? "travado"}
                pergunta={pergunta}
                travadoComo={encerrada ? completa : "A assistente está escrevendo…"}
                focar={chat === "aberto"}
                ocupado={ocupado}
                onEnviar={(v) => conversa.responder(v)}
                onPular={pergunta && !pergunta.obrigatorio ? () => conversa.responder("", { pulou: true }) : undefined}
              />
            </div>
          </div>
        </div>
      </div>

      <ChaveNaConversa aberta={conversa.chave.aberta} onFechar={conversa.chave.fechar} />
    </section>
  );
}
