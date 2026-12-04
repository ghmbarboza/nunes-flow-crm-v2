import { Check } from "lucide-react";
import { s } from "../estilos";
import type { AcaoDoGuia, ConteudoConexao, EscolhaGanhos, EtapaDoAndamento } from "../conteudo";
import { BotoesResposta } from "./BotoesResposta";
import { CartaoArquivo } from "./CartaoArquivo";
import { CartaoConferencia } from "./CartaoConferencia";
import { CartaoErro } from "./CartaoErro";
import { CartaoGanhos } from "./CartaoGanhos";
import { CartaoGuia } from "./CartaoGuia";
import { CartaoMensagem } from "./CartaoMensagem";
import { CartaoSistemas } from "./CartaoSistemas";
import { c } from "./estilos";

/** O que cada toque faz. Quem monta a conversa decide; o cartão só avisa. */
export interface AcoesDoConteudo {
  /** Id do catálogo, ou `OUTRO_SISTEMA`. */
  escolherSistema?: (id: string) => void;
  responder?: (valor: string) => void;
  copiouMensagem?: () => void;
  enviarArquivo?: (arquivo: File) => void;
  mudarGanhos?: (escolha: EscolhaGanhos) => void;
  confirmarGanhos?: (escolha: EscolhaGanhos) => void;
  tentarDeNovo?: () => void;
  /** Sem esta ação, o "Pedir ajuda" do cartão de erro não aparece. */
  pedirAjuda?: () => void;
  /** O passo a passo por partes: "Pronto", "Não achei", "Abrir o Omie" e "Ver em vídeo". Sem ela, o cartão fica só para ver. */
  guia?: (acao: AcaoDoGuia) => void;
}

/**
 * Mostra um `ConteudoConexao` dentro do balão da assistente (o `renderConteudo`
 * da `ListaDeMensagens`). `travado`: a conversa já passou deste cartão (ou está
 * ocupada), ele fica só para ver. `escolhido`: o que a pessoa tocou (sistema ou
 * resposta rápida), para o cartão antigo mostrar a escolha. `focar`: o cartão
 * acabou de chegar e a conversa espera um toque nele: ao montar, o foco vai para
 * a primeira opção (ou o botão principal), para o teclado não se perder.
 * Sistemas, respostas e arquivo sem a ação ligada ficam travados: tocar não
 * faria nada.
 */
export function ConteudoDaConversa({
  conteudo,
  acoes = {},
  travado = false,
  ocupado = false,
  escolhido,
  focar = false,
}: {
  conteudo: ConteudoConexao;
  acoes?: AcoesDoConteudo;
  travado?: boolean;
  ocupado?: boolean;
  escolhido?: string | null;
  focar?: boolean;
}) {
  const nada = () => {};
  switch (conteudo.tipo) {
    case "sistemas":
      return (
        <CartaoSistemas
          sistemas={conteudo.sistemas}
          onEscolher={acoes.escolherSistema ?? nada}
          escolhido={escolhido}
          travado={travado || !acoes.escolherSistema}
          focar={focar}
        />
      );
    case "guia":
      return (
        <CartaoGuia
          titulo={conteudo.titulo}
          passos={conteudo.passos}
          atual={conteudo.atual}
          video={conteudo.video}
          onAcao={acoes.guia}
          travado={travado || !acoes.guia}
          focar={focar}
        />
      );
    case "mensagem":
      return <CartaoMensagem titulo={conteudo.titulo} texto={conteudo.texto} rotuloCopiar={conteudo.rotuloCopiar} avisoCopiado={conteudo.avisoCopiado} onCopiar={acoes.copiouMensagem} focar={focar} />;
    case "arquivo":
      return (
        <CartaoArquivo
          aceita={conteudo.aceita}
          descricao={conteudo.descricao}
          maxBytes={conteudo.maxBytes}
          rotulo={conteudo.rotulo}
          onArquivo={acoes.enviarArquivo ?? nada}
          travado={travado || !acoes.enviarArquivo}
          ocupado={ocupado}
          focar={focar}
        />
      );
    case "ganhos":
      return (
        <CartaoGanhos
          sistema={conteudo.sistema}
          ver={conteudo.ver}
          fazer={conteudo.fazer}
          naoLibera={conteudo.naoLibera}
          escolha={conteudo.escolha}
          rotuloConfirmar={conteudo.rotuloConfirmar}
          permiteNada={conteudo.permiteNada}
          onMudar={acoes.mudarGanhos}
          onConfirmar={acoes.confirmarGanhos}
          travado={travado}
          focar={focar}
        />
      );
    case "conferencia":
      return <CartaoConferencia sistema={conteudo.sistema} titulo={conteudo.titulo} linhas={conteudo.linhas} />;
    case "erro":
      return (
        <CartaoErro
          mensagem={conteudo.mensagem}
          rotuloAcao={conteudo.acao}
          onAcao={acoes.tentarDeNovo}
          rotuloExtra={conteudo.extra?.rotulo}
          onExtra={conteudo.extra && acoes.responder ? () => acoes.responder!(conteudo.extra!.valor) : undefined}
          onAjuda={acoes.pedirAjuda}
          detalhe={conteudo.detalhe}
          ocupado={ocupado}
          travado={travado}
          focar={focar}
        />
      );
    case "respostas":
      return (
        <BotoesResposta
          opcoes={conteudo.opcoes}
          maximo={conteudo.maximo}
          onEscolher={acoes.responder ?? nada}
          escolhido={escolhido}
          travado={travado || !acoes.responder}
          focar={focar}
        />
      );
    case "andamento":
      if (!conteudo.etapas?.length) return <p className={`${s.bolha} ${s.texto}`} data-testid="conversa-andamento">{conteudo.texto}</p>;
      return <Andamento texto={conteudo.texto} etapas={conteudo.etapas} />;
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

/**
 * O trabalho em andamento com as etapas ("Abrindo o manual", "Procurando o que
 * a IA pode ver", "Separando por área da empresa"): as feitas com o check, a de
 * agora (a primeira não feita) em destaque, as que faltam mais claras.
 */
function Andamento({ texto, etapas }: { texto: string; etapas: EtapaDoAndamento[] }) {
  const agora = etapas.findIndex((e) => !e.feita);
  return (
    <div className={`${s.bolha} ${s.texto} ${c.andamento}`} data-testid="conversa-andamento">
      <p>{texto}</p>
      <ol className={c.etapas} data-testid="conversa-andamento-etapas">
        {etapas.map((e, i) => {
          const situacao = e.feita ? "feita" : i === agora ? "agora" : "falta";
          return (
            <li
              key={`${i}-${e.texto}`}
              className={c.etapa}
              data-situacao={situacao}
              aria-current={situacao === "agora" ? "step" : undefined}
              data-testid="conversa-andamento-etapa"
            >
              <span className={c.etapaMarca} aria-hidden="true">
                {e.feita ? <Check size={14} strokeWidth={3} /> : null}
              </span>
              <span>
                <span className={c.sr}>{situacao === "feita" ? "Feito: " : situacao === "agora" ? "Agora: " : "Depois: "}</span>
                {e.texto}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
