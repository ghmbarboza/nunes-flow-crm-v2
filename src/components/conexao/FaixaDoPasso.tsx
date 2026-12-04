import { useEffect, useId, useRef } from "react";
import { AncoraBotao, Botao, cx, type Classes } from "@/components/via";
import { AJUDA_VIVER_DE_IA, linkDoWhatsAppDaAjuda, type ContatoDaAjuda } from "@/lib/ajuda";
import { numeroVisivel, passoVisivel, type PassoDaJornada } from "./jornada";
import { PASSOS_DA_BARRA, TEXTOS } from "./textos";
import estilos from "./Conexao.module.css";

const s = estilos as Classes<"faixa" | "faixaLinha" | "passo" | "passoSep" | "passoRotulo" | "barra" | "sr" | "menu" | "botao" | "horario">;

/**
 * A faixa do cabeçalho do chat: "Passo X de 3" com o nome do passo, a barra
 * das três etapas e "Precisa de ajuda?", sempre visível. A ajuda abre um menu
 * (toque, não hover): "Me explica de novo", "Me mostra passo a passo" (na
 * pergunta da chave), "Ver em vídeo" (quando o sistema tem vídeo), "Falar com
 * o suporte do Flow CRM" (WhatsApp da org ou o padrão, com a mensagem pronta;
 * some enquanto o número não existir), "Mensagem pronta para o suporte do
 * {sistema}" e "Trocar de sistema" (no celular o painel some, e o "Trocar" dele
 * também fica aqui). Quando o menu fecha (por uma das opções, pelo botão ou
 * pelo Esc), o foco volta ao "Precisa de ajuda?".
 * `conectada`: a conexão já está ligada (a faixa diz "Conectado").
 * `desligada`: a linha está desligada e ele ainda não pediu "Conectar de novo"
 * (a faixa diz "Desconectado", e o acesso e a conferência voltam a faltar).
 * `pronta`: a conexão desta conversa acabou de ser ligada ("Pronto").
 */
export function FaixaDoPasso({
  passo,
  sistema,
  aberta,
  onAbrir,
  onExplicar,
  onSuporte,
  mensagemParaAEquipe,
  contato = AJUDA_VIVER_DE_IA,
  conectada = false,
  desligada = false,
  pronta = false,
  onPassoAPasso,
  onVideo,
  onTrocar,
}: {
  passo: PassoDaJornada;
  sistema: string | null;
  aberta: boolean;
  onAbrir: (aberta: boolean) => void;
  onExplicar: () => void;
  onSuporte: () => void;
  /** O texto que vai no WhatsApp: o sistema, o passo e o que deu errado. */
  mensagemParaAEquipe: string;
  contato?: ContatoDaAjuda;
  conectada?: boolean;
  desligada?: boolean;
  pronta?: boolean;
  /** "Me mostra passo a passo": só quando a conversa aceita agora (a pergunta da chave). */
  onPassoAPasso?: () => void;
  /** "Ver em vídeo": só quando o sistema tem o guia em vídeo. */
  onVideo?: () => void;
  /** "Trocar de sistema": só enquanto nada foi guardado. */
  onTrocar?: () => void;
}) {
  const id = useId();
  const botao = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const n = numeroVisivel(passo);
  const fechado = conectada || desligada || pronta;
  const atual = fechado ? undefined : PASSOS_DA_BARRA.find((p) => p.chave === passoVisivel(passo));
  const texto = conectada ? "Conectado" : desligada ? "Desconectado" : pronta ? "Pronto" : `Passo ${n} de 3`;
  const whatsapp = linkDoWhatsAppDaAjuda(mensagemParaAEquipe, contato);

  // Ao abrir, o foco vai para a primeira opção. Ao fechar, ele volta ao botão, se
  // estava no menu (que sumiu) ou solto na página; nunca rouba o foco de outro lugar.
  const estavaAberta = useRef(aberta);
  useEffect(() => {
    if (aberta) menu.current?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
    else if (estavaAberta.current) {
      const ativo = document.activeElement;
      if (!ativo || ativo === document.body || !ativo.isConnected) botao.current?.focus({ preventScroll: true });
    }
    estavaAberta.current = aberta;
  }, [aberta]);
  const fechar = () => {
    onAbrir(false);
    botao.current?.focus({ preventScroll: true });
  };

  return (
    <div className={s.faixa}>
      <div className={s.faixaLinha}>
        <p className={s.passo} data-testid="conexao-passo">
          {texto}
          {atual && (
            <>
              <span className={s.passoSep}> · </span>
              <span className={s.passoRotulo}>{atual.rotulo}</span>
            </>
          )}
        </p>
        <Botao
          ref={botao}
          variante="contorno"
          tamanho="grande"
          className={s.botao}
          aria-expanded={aberta}
          aria-controls={`${id}-menu`}
          onClick={() => onAbrir(!aberta)}
          data-testid="conexao-ajuda"
        >
          Precisa de ajuda?
        </Botao>
      </div>
      <ol className={s.barra} aria-label="Etapas da conexão">
        {PASSOS_DA_BARRA.map((p, i) => {
          const situacao = desligada && (p.chave === "acesso" || p.chave === "conferencia")
            ? "falta"
            : conectada || pronta || n > i + 1 ? "feito" : n === i + 1 ? "atual" : "falta";
          return (
            <li key={p.chave} data-situacao={situacao} aria-current={situacao === "atual" ? "step" : undefined} data-testid={`conexao-barra-${p.chave}`}>
              <span className={s.sr}>
                {`Passo ${i + 1} de 3, ${p.rotulo}${situacao === "feito" ? " (feito)" : situacao === "atual" ? " (atual)" : ""}`}
              </span>
            </li>
          );
        })}
      </ol>
      {aberta && (
        <div
          ref={menu}
          id={`${id}-menu`}
          className={s.menu}
          role="group"
          aria-label="Ajuda"
          data-testid="conexao-ajuda-menu"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              fechar();
            }
          }}
        >
          <Botao variante="suave" tamanho="grande" className={s.botao} onClick={onExplicar} data-testid="conexao-ajuda-explicar">
            Me explica de novo
          </Botao>
          {onPassoAPasso && (
            <Botao variante="suave" tamanho="grande" className={s.botao} onClick={onPassoAPasso} data-testid="conexao-ajuda-passo-a-passo">
              {TEXTOS.meMostraPassoAPasso}
            </Botao>
          )}
          {onVideo && (
            <Botao variante="suave" tamanho="grande" className={s.botao} onClick={onVideo} data-testid="conexao-ajuda-video">
              {TEXTOS.verEmVideo}
            </Botao>
          )}
          {whatsapp && (
            <>
              <AncoraBotao
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                variante="suave"
                tamanho="grande"
                className={s.botao}
                data-testid="conexao-ajuda-whatsapp"
              >
                {TEXTOS.falarComOSuporte}
              </AncoraBotao>
              {contato.horario && <p className={s.horario}>Atendimento {contato.horario}.</p>}
            </>
          )}
          {sistema && (
            <Botao variante="suave" tamanho="grande" className={cx(s.botao)} onClick={onSuporte} data-testid="conexao-ajuda-suporte">
              Mensagem pronta para o suporte do {sistema}
            </Botao>
          )}
          {onTrocar && (
            <Botao variante="suave" tamanho="grande" className={s.botao} onClick={onTrocar} data-testid="conexao-ajuda-trocar">
              {TEXTOS.trocarDeSistema}
            </Botao>
          )}
        </div>
      )}
    </div>
  );
}
