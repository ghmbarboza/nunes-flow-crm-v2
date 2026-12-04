import { useEffect, useId, useRef, useState, type Ref } from "react";
import { Aviso, Botao, BotaoLink, Cartao, CartaoTopo, Esqueleto, type Classes } from "@/components/via";
import { CHANNEL_META } from "@/components/whatsapp/ChannelBadge";
import { useAuth } from "@/hooks/useAuth";
import { useScoreHistory, type ScoreHistory } from "@/hooks/useLeadScoring";
import { quandoComHora } from "@/lib/format";
import { diaDeBrasilia } from "@/lib/painel";
import {
  CAMINHO_DAS_REGRAS_DA_PONTUACAO, motivoNaTela, pontosPorExtenso, variacaoDePontos,
} from "@/lib/pontuacao";
import estilos from "./PontuacaoDoContato.module.css";

const s = estilos as Classes<
  | "historico" | "subtitulo" | "vazio" | "lista" | "item" | "textos" | "motivo" | "quando" | "variacao"
  | "carregando" | "mais" | "fim"
>;

/** Quantos eventos a ficha mostra de cara; "Ver mais" mostra o resto do que veio. */
export const EVENTOS_A_VISTA = 10;
/** Quantos eventos a ficha lê do histórico. */
export const EVENTOS_LIDOS = 50;

/**
 * O nome do canal do evento. Canal desconhecido não aparece: o `channelMeta` cairia
 * no WhatsApp, e o canal estaria errado.
 */
function nomeDoCanal(canal: string | null): string | null {
  if (!canal || !Object.prototype.hasOwnProperty.call(CHANNEL_META, canal)) return null;
  return CHANNEL_META[canal].label;
}

type PropsDoEvento = {
  evento: ScoreHistory;
  hoje: string;
  /** Só o primeiro item que o "Ver mais" revela: ele recebe o foco. */
  refDoFoco?: Ref<HTMLLIElement>;
};

function Evento({ evento, hoje, refDoFoco }: PropsDoEvento) {
  const canal = nomeDoCanal(evento.channel);
  return (
    <li
      ref={refDoFoco}
      // Focável só pelo código: o Tab não para em cada item.
      tabIndex={refDoFoco ? -1 : undefined}
      className={s.item}
      data-testid="contact-pontuacao-item"
    >
      <div className={s.textos}>
        <p className={s.motivo}>{motivoNaTela(evento.reason)}</p>
        <p className={s.quando}>
          <time dateTime={evento.created_at}>{quandoComHora(evento.created_at, hoje)}</time>
          {canal ? ` · ${canal}` : null}
        </p>
      </div>
      <span className={s.variacao}>{variacaoDePontos(evento.points)}</span>
    </li>
  );
}

type Props = {
  contatoId: string;
  /** A pontuação de agora (`contacts.lead_score`): o histórico explica, o total é este. */
  total: number;
};

/**
 * Ficha do contato > "Pontuação": o total e de onde vieram os pontos. Substitui o
 * histórico da antiga tela da pontuação; as regras ficam em Configurações, só para
 * o administrador (docs/spec-ux-analises.md, decisão 1).
 */
export function PontuacaoDoContato({ contatoId, total }: Props) {
  const idTitulo = useId();
  const { isAdmin } = useAuth();
  const { data, isLoading, error, refetch } = useScoreHistory(contatoId, EVENTOS_LIDOS);
  const [tudo, setTudo] = useState(false);
  const primeiroRevelado = useRef<HTMLLIElement>(null);
  const hoje = diaDeBrasilia(new Date());

  const eventos = data ?? [];
  const visiveis = tudo ? eventos : eventos.slice(0, EVENTOS_A_VISTA);

  // O "Ver mais" some ao abrir: sem isto o foco cairia no body, e o leitor de tela
  // perderia o lugar. Ele vai para o 11º item, o primeiro que apareceu.
  useEffect(() => {
    if (tudo) primeiroRevelado.current?.focus();
  }, [tudo]);

  return (
    <Cartao as="section" ariaLabelledby={idTitulo} data-testid="contact-pontuacao">
      <CartaoTopo
        id={idTitulo}
        titulo="Pontuação"
        apoio={pontosPorExtenso(total)}
        acao={
          isAdmin ? (
            <BotaoLink to={CAMINHO_DAS_REGRAS_DA_PONTUACAO} variante="discreto" tamanho="compacto">
              Ver as regras
            </BotaoLink>
          ) : undefined
        }
      />
      <div className={s.historico}>
        <h3 className={s.subtitulo}>De onde vieram os pontos</h3>
        {error ? (
          // O testid de erro é o que os e2e procuram para dizer que a tela quebrou.
          <div data-testid="error-state">
            <Aviso
              tom="erro"
              compacto
              titulo="Não foi possível carregar a pontuação."
              acao={
                <Botao variante="contorno" tamanho="compacto" onClick={() => void refetch()}>
                  Tentar de novo
                </Botao>
              }
            />
          </div>
        ) : isLoading ? (
          <div className={s.carregando} role="status">
            <span className="sr-only">Carregando a pontuação</span>
            <Esqueleto forma="texto" linhas={2} largura="60%" />
            <Esqueleto forma="texto" linhas={2} largura="60%" />
            <Esqueleto forma="texto" linhas={2} largura="60%" />
          </div>
        ) : eventos.length === 0 ? (
          <p className={s.vazio}>
            Ainda sem pontos. Eles chegam com as mensagens, as conversas novas e a qualificação da IA.
          </p>
        ) : (
          <>
            {/* O motivo pode trazer o nome que a empresa deu à regra: fica fora da telemetria. */}
            <ul className={s.lista} aria-label="De onde vieram os pontos" data-via-mask>
              {visiveis.map((evento, i) => (
                <Evento
                  key={evento.id}
                  evento={evento}
                  hoje={hoje}
                  refDoFoco={i === EVENTOS_A_VISTA ? primeiroRevelado : undefined}
                />
              ))}
            </ul>
            {!tudo && eventos.length > EVENTOS_A_VISTA ? (
              // A margem negativa igual ao recuo do botão alinha o texto com os motivos.
              <Botao
                variante="discreto"
                tamanho="compacto"
                className={`${s.mais} -ml-[var(--via-esp-4)]`}
                onClick={() => setTudo(true)}
              >
                Ver mais
              </Botao>
            ) : null}
            {/* A consulta lê no máximo 50: com a lista aberta e cheia, pode haver mais antigos. */}
            {tudo && eventos.length >= EVENTOS_LIDOS ? (
              <p className={s.fim}>Mostrando os {EVENTOS_LIDOS} mais recentes.</p>
            ) : null}
          </>
        )}
      </div>
    </Cartao>
  );
}
