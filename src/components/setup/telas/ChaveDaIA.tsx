import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, ExternalLink } from "lucide-react";
import { AncoraBotao, Aviso, Botao, CampoSenha, Estado } from "@/components/via";
import { useGuardarChaveDaIA } from "@/hooks/useChaveDaIA";
import {
  CONSOLE_DA_ANTHROPIC, MODELO_DAS_RESPOSTAS, MSG_CHAVE_NAO_GUARDOU, PASSOS_DA_CHAVE, type ChaveGuardada,
} from "@/lib/chaveDaIA";
import s from "./Canal.module.css";

/** O olho do cartão: recebe o foco quando o cartão abre pela chave. */
export const ID_OLHO_DA_CHAVE = "canal-chave-olho";
/** O título do resultado: recebe o foco quando a chave foi guardada. */
export const ID_TITULO_DA_CHAVE = "canal-chave-titulo";

const ID_CAMPO = "setup-chave-campo";
const ID_PASSOS = "canal-chave-passos";
const FALHA = MSG_CHAVE_NAO_GUARDOU;
const CONFERINDO = "Conferindo a chave com a Anthropic…";

const PREFIXO_DA_CHAVE = "sk-ant-";

/** O prefixo da chave inteiro numa linha: pelo hífen, o navegador o partiria em "sk-" e "ant-". */
function comPrefixoInteiro(texto: string): ReactNode[] {
  return texto.split(PREFIXO_DA_CHAVE).flatMap((parte, i) =>
    i === 0
      ? [parte]
      : [
          <span key={i} className={s.semQuebra}>
            {PREFIXO_DA_CHAVE}
          </span>,
          parte,
        ],
  );
}

/** O nome do modelo numa linha só ("Claude" não fica no fim de uma e "Haiku 5.5" no começo da outra). */
const MODELO_NUMA_LINHA = MODELO_DAS_RESPOSTAS.replace(/ /g, "\u00A0");

/**
 * Em que pé está a vista: `pedindo` (o campo na tela, parado; também depois de
 * um erro e de "Trocar a chave"), `conferindo` (um pedido em curso) ou
 * `resultado` (a chave foi guardada, com ou sem aviso, e o resultado está na tela).
 */
export type EstadoDaChave = "pedindo" | "conferindo" | "resultado";

interface Props {
  onContinuar: () => void;
  /**
   * Avisa cada mudança de estado. Quem envolve para o "Fazer depois" durante a
   * conferência (sair ali levaria o pedido embora sem resultado), tira no
   * resultado (o "Continuar" já está ali) e o devolve em "Trocar a chave" (quem
   * não tem outra chave para colar não fica sem saída).
   */
  onEstado?: (estado: EstadoDaChave) => void;
}

/**
 * O pedido da chave da Anthropic, no diálogo da conversa (`ChaveNaConversa`):
 * o passo a passo, o campo e o resultado da conferência (ok, ou guardada com
 * aviso).
 *
 * A chave só existe no estado do campo, e só até o pedido terminar: deu certo
 * ou não, o campo é limpo.
 */
export function ChaveDaIA({ onContinuar, onEstado }: Props) {
  const { guardar, guardando } = useGuardarChaveDaIA();
  const [valor, setValor] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [guardada, setGuardada] = useState<ChaveGuardada | null>(null);

  // Dois Enter seguidos chegam antes de o estado mudar: a trava é o ref.
  const emCurso = useRef(false);
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  // O foco espera o alvo existir (o título só entra com o resultado).
  const focoPendente = useRef<string | null>(null);
  useEffect(() => {
    const id = focoPendente.current;
    if (!id) return;
    const el = document.getElementById(id);
    if (!el) return;
    focoPendente.current = null;
    el.focus({ preventScroll: true });
  });

  const ocupado = enviando || guardando;
  const vazio = !valor.trim();

  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (emCurso.current || vazio) return;
    emCurso.current = true;
    setEnviando(true);
    setErro(null);
    onEstado?.("conferindo");
    try {
      const r = await guardar(valor);
      if (!montado.current) return;
      setValor("");
      focoPendente.current = ID_TITULO_DA_CHAVE;
      setGuardada(r);
      onEstado?.("resultado");
    } catch (falha) {
      if (!montado.current) return;
      setValor("");
      setErro(falha instanceof Error && falha.message.trim() ? falha.message : FALHA);
      focoPendente.current = ID_CAMPO;
      onEstado?.("pedindo");
    } finally {
      emCurso.current = false;
      if (montado.current) setEnviando(false);
    }
  };

  const trocar = () => {
    setGuardada(null);
    setValor("");
    setErro(null);
    focoPendente.current = ID_CAMPO;
    onEstado?.("pedindo");
  };

  const continuar = (
    <Botao
      tamanho="grande"
      iconeDepois={<ArrowRight size={18} strokeWidth={2} />}
      onClick={onContinuar}
      data-testid="setup-chave-continuar"
    >
      Continuar
    </Botao>
  );

  return (
    <div data-testid="setup-chave">
      {!guardada && (
        <>
          <p className={s.olho} id={ID_OLHO_DA_CHAVE} tabIndex={-1}>
            Chave da Anthropic
          </p>
          <div className={s.chave}>
            <div className={s.chavePassos}>
              <h2 id={ID_PASSOS} className={s.chavePassosTitulo}>
                Como criar a chave
              </h2>
              <ol className={s.chaveLista} aria-labelledby={ID_PASSOS}>
                {PASSOS_DA_CHAVE.map((passo) => (
                  // Um filho só: o item é uma grade de duas colunas (o número e o texto).
                  <li key={passo}>
                    <span>{comPrefixoInteiro(passo)}</span>
                  </li>
                ))}
              </ol>
              <AncoraBotao
                href={CONSOLE_DA_ANTHROPIC.chaves}
                externo
                variante="contorno"
                tamanho="compacto"
                iconeDepois={<ExternalLink size={16} strokeWidth={2} />}
                className={s.chaveConsole}
                data-testid="setup-chave-console"
              >
                Abrir o console da Anthropic
              </AncoraBotao>
            </div>

            <form className={s.chaveForm} onSubmit={(e) => void enviar(e)} noValidate>
              <CampoSenha
                id={ID_CAMPO}
                rotulo="Chave da Anthropic"
                dica="Ela fica guardada no cofre e não volta para a tela."
                rotuloMostrar="Mostrar chave"
                rotuloOcultar="Ocultar chave"
                placeholder="sk-ant-..."
                autoComplete="off"
                spellCheck={false}
                value={valor}
                readOnly={ocupado}
                onChange={(e) => {
                  setValor(e.target.value);
                  if (erro) setErro(null);
                }}
                data-testid="setup-chave-campo"
              />
              {erro && (
                <div data-testid="setup-chave-erro">
                  <Aviso tom="erro">{comPrefixoInteiro(erro)}</Aviso>
                </div>
              )}
              <div className={s.chaveEnvio}>
                <Botao type="submit" carregando={ocupado} disabled={vazio} data-testid="setup-chave-guardar">
                  Conferir e guardar
                </Botao>
                {/* A linha visível; quem anuncia é a região abaixo, que existe sempre
                    (região viva que nasce já com texto pode não ser lida). */}
                {ocupado && (
                  <p className={s.chaveStatus} aria-hidden="true">
                    {CONFERINDO}
                  </p>
                )}
                <p className={s.sr} role="status">
                  {ocupado ? CONFERINDO : ""}
                </p>
              </div>
            </form>
          </div>
        </>
      )}

      {guardada && guardada.conferencia === "ok" && (
        <div className={s.chaveFim} data-testid="setup-chave-sucesso">
          <Estado tom="sucesso" rotulo="Chave conferida" />
          <h2 id={ID_TITULO_DA_CHAVE} className={s.sucessoTitulo} tabIndex={-1}>
            Pronto, a chave está guardada.
          </h2>
          <p className={s.sucessoFrase}>As respostas da atendente vão sair pelo {MODELO_NUMA_LINHA}.</p>
          <div className={s.acoes}>{continuar}</div>
        </div>
      )}

      {guardada && guardada.conferencia !== "ok" && (
        <div className={s.chaveFim} data-testid="setup-chave-aviso">
          <Estado tom="atencao" rotulo="Chave guardada, com um aviso" />
          <h2 id={ID_TITULO_DA_CHAVE} className={s.sucessoTitulo} tabIndex={-1}>
            A chave está guardada.
          </h2>
          <Aviso tom="atencao" className={s.chaveAviso}>
            {guardada.aviso}
          </Aviso>
          <div className={s.acoes}>
            {continuar}
            <Botao variante="discreto" onClick={trocar} data-testid="setup-chave-trocar">
              Trocar a chave
            </Botao>
          </div>
        </div>
      )}
    </div>
  );
}
