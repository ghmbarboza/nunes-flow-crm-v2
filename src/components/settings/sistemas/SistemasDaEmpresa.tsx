import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Plus, Unplug } from "lucide-react";
import { Botao, BotaoLink, Cartao, CONSULTA_DO_CELULAR, Estado, useMidia, type Classes } from "@/components/via";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { desconectarConexao } from "@/components/conexao/servicos";
import type { PassoDaJornada } from "@/components/conexao/jornada";
import { TEXTOS } from "@/components/conexao/textos";
import { useOrgId } from "@/hooks/useOrgId";
import { linkDaConexao, relerFerramentas, useSistemasDaEmpresa, type LinhaFerramenta } from "@/lib/ferramentaExterna";
import { esquecerPrimeirosPassos } from "@/lib/voltaDaConexao";
import {
  acaoDaConexao, conexoesDoCartao, daJornada, estadoDaConexao, inicialDoSistema, nomeDoSistema, nomeNaFrase, situacaoDaConexao,
} from "./linhas";
import { usePassosDasConexoes } from "./usePassosDasConexoes";
import estilos from "./SistemasDaEmpresa.module.css";

const s = estilos as Classes<
  | "topo" | "cabeca" | "titulo" | "apoio" | "lista" | "linha" | "inicial" | "textos" | "nome" | "estado" | "acoes" | "vagaDoMenu"
  | "confirmacao" | "pergunta" | "erro" | "botoes" | "rodape" | "preparando"
>;

type Fase = "fechado" | "confirmando" | "desligando" | "erro";

/**
 * Uma linha do cartão: a inicial, o nome, o estado e um botão só, que abre a
 * conversa da conexão. Na conexão feita pela conversa, o "..." tem
 * "Desconectar", que abre embaixo da linha a confirmação em palavras simples:
 * o que deixa de funcionar e que nada é apagado no sistema. A confirmação abre
 * quando o menu fecha (com ele aberto, o foco fica preso nele), com o foco no
 * "Desconectar" dela; "Cancelar" devolve o foco ao "...".
 */
function LinhaDoSistema({
  linha, passo, vagaDoMenu, aoAbrir, aoDesconectar, aoPerderConfirmacao,
}: {
  linha: LinhaFerramenta;
  passo: PassoDaJornada | null;
  /** Alguma linha da lista tem o "...": a que não tem guarda o lugar dele, para os botões ficarem numa coluna só. */
  vagaDoMenu: boolean;
  aoAbrir: () => void;
  aoDesconectar: () => Promise<void>;
  /** A confirmação sumiu sem o dono pedir (a lista relida mudou a linha): o pai leva o foco ao título, se ele caiu. */
  aoPerderConfirmacao: () => void;
}) {
  const nome = nomeDoSistema(linha);
  const naFrase = nomeNaFrase(linha);
  const estado = estadoDaConexao(linha, passo);
  const acao = acaoDaConexao(linha);
  const desligavel = daJornada(linha);
  const [fase, setFase] = useState<Fase>("fechado");
  const escolheuDesconectar = useRef(false);
  const botaoMais = useRef<HTMLButtonElement>(null);
  const confirmar = useRef<HTMLButtonElement>(null);
  const voltarFoco = useRef(false);
  const idPergunta = useId();

  // A linha deixou de ser desligável (outra aba desconectou, a lista foi relida):
  // a confirmação fecha de vez. Sem isso, ela voltaria sozinha se a linha fosse
  // ligada de novo depois.
  useEffect(() => {
    if (desligavel) return;
    escolheuDesconectar.current = false;
    if (fase === "fechado") return;
    setFase("fechado");
    aoPerderConfirmacao();
  }, [desligavel, fase, aoPerderConfirmacao]);

  useEffect(() => {
    if (fase === "confirmando" || fase === "erro") confirmar.current?.focus();
    if (fase === "fechado" && voltarFoco.current) {
      voltarFoco.current = false;
      botaoMais.current?.focus();
    }
  }, [fase]);

  const desligar = async () => {
    setFase("desligando");
    try {
      await desconectarConexao(linha.id);
      await aoDesconectar();
      setFase("fechado");
    } catch (e) {
      console.warn("Não deu para desconectar o sistema.", e);
      setFase("erro");
    }
  };

  const confirmando = desligavel && fase !== "fechado";

  return (
    <li className={s.linha} data-testid="integration-sistema" data-situacao={situacaoDaConexao(linha) ?? undefined}>
      <span className={s.inicial} aria-hidden="true" data-testid="integration-sistema-inicial">{inicialDoSistema(nome)}</span>
      <div className={s.textos}>
        <span className={s.nome}>{nome}</span>
        <Estado tom={estado.tom} rotulo={estado.rotulo} className={s.estado} />
      </div>
      <div className={s.acoes}>
        <BotaoLink to={acao.para} variante="contorno" aria-label={acao.rotuloAcessivel} onClick={aoAbrir} data-testid={acao.testId}>
          {acao.rotulo}
        </BotaoLink>
        {desligavel && (
          <MenuDaLinha
            rotulo={`Mais ações do ${naFrase}`}
            testId="integration-sistema-mais"
            refDoBotao={botaoMais}
            aoFecharFoco={(evento) => {
              if (!escolheuDesconectar.current) return;
              escolheuDesconectar.current = false;
              evento.preventDefault();
              if (fase === "fechado") setFase("confirmando");
              else confirmar.current?.focus();
            }}
          >
            <DropdownMenuItem
              onSelect={() => {
                escolheuDesconectar.current = true;
              }}
              data-testid="integration-sistema-desconectar"
            >
              <Unplug className="mr-2 h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              Desconectar
            </DropdownMenuItem>
          </MenuDaLinha>
        )}
        {!desligavel && vagaDoMenu && (
          <span className={s.vagaDoMenu} aria-hidden="true" data-testid="integration-sistema-vaga-do-menu" />
        )}
      </div>
      {confirmando && (
        <div role="group" aria-labelledby={idPergunta} className={s.confirmacao} data-testid="integration-sistema-confirmar">
          <p id={idPergunta} className={s.pergunta}>
            {TEXTOS.confirmarDesconectar(naFrase)}
          </p>
          {fase === "erro" && (
            <p role="alert" className={s.erro} data-testid="integration-sistema-desconectar-erro">
              Não deu para desconectar o {naFrase} agora. Tente de novo em alguns minutos.
            </p>
          )}
          <div className={s.botoes}>
            <Botao
              ref={confirmar}
              variante="perigo"
              carregando={fase === "desligando"}
              onClick={() => void desligar()}
              data-testid="integration-sistema-desconectar-sim"
            >
              {fase === "erro" ? "Tentar de novo" : "Desconectar"}
            </Botao>
            <Botao
              variante="contorno"
              disabled={fase === "desligando"}
              onClick={() => {
                voltarFoco.current = true;
                setFase("fechado");
              }}
              data-testid="integration-sistema-desconectar-cancelar"
            >
              Cancelar
            </Botao>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Configurações › Integrações › "Sistemas da sua empresa": a entrada da conversa
 * "Conectar meu sistema" (/integracoes/conectar). Quem lê é o dono, sem
 * programador: palavras simples, nenhum termo técnico, no tamanho das outras
 * telas de Configurações. Uma linha por conexão que já começou (o que falta
 * terminar primeiro), cada uma com um botão só para a conversa dela; a que
 * falta terminar diz onde parou. "Conectar outro sistema" fica fora do
 * destaque: no topo no computador, embaixo da lista no celular (um só, na
 * ordem em que aparece). Sem conexão, o convite com o botão principal. Sem a
 * tabela no banco (a migration não chegou), o cartão diz que a parte está
 * sendo preparada e não leva à conversa. O tour aponta para este cartão
 * (`#integracoes-ferramentas`, parada "Integrações"). Spec: docs/spec-ux-sistemas.md.
 */
export function SistemasDaEmpresa() {
  const orgId = useOrgId();
  const { linhas, semTabela } = useSistemasDaEmpresa();
  const conexoes = conexoesDoCartao(linhas);
  const passos = usePassosDasConexoes(orgId, linhas);
  const celular = useMidia(CONSULTA_DO_CELULAR);
  const titulo = useRef<HTMLHeadingElement>(null);
  const [aviso, setAviso] = useState("");
  const temConexao = conexoes.length > 0;
  const algumComMenu = conexoes.some(daJornada);

  /**
   * Depois de "Desconectar", a confirmação some com o "..." (a conexão deixa de
   * ser desligável): o foco vai para o título do cartão, que diz onde ele está,
   * e o leitor de tela ouve que deu certo. Sem `preventScroll`: no celular, o
   * título pode estar fora da tela.
   */
  const depoisDeDesconectar = async (linha: LinhaFerramenta) => {
    // Esvazia antes: o mesmo aviso de novo (o mesmo sistema, outra vez) também é lido.
    setAviso("");
    await relerFerramentas(orgId);
    setAviso(`O ${nomeNaFrase(linha)} foi desconectado.`);
    titulo.current?.focus();
  };
  // Estável: a linha chama de dentro de um efeito.
  const focarTituloSeCaiu = useCallback(() => {
    const ativo = document.activeElement;
    if (!ativo || ativo === document.body) titulo.current?.focus();
  }, []);
  // Uma ida (ou volta) antiga dos Primeiros passos não vale para quem abre a
  // conversa por aqui: a saída dela vai para o painel, não para /setup.
  const abrirConversa = () => esquecerPrimeirosPassos();

  const conectarOutro = (
    <BotaoLink
      to={linkDaConexao()}
      variante="contorno"
      icone={<Plus size={18} strokeWidth={1.75} aria-hidden="true" />}
      onClick={abrirConversa}
      data-testid="integrations-conectar-outro"
    >
      Conectar outro sistema
    </BotaoLink>
  );

  return (
    <div id="integracoes-ferramentas" className="lg:col-span-2" data-identidade="via">
      <Cartao ariaLabelledby="sistemas-da-empresa-titulo" data-testid="integration-sistemas">
        <div className={s.topo}>
          <div className={s.cabeca}>
            <h2 ref={titulo} id="sistemas-da-empresa-titulo" tabIndex={-1} className={s.titulo} data-testid="integration-sistemas-titulo">
              Sistemas da sua empresa
            </h2>
            <p className={s.apoio}>
              Conecte o programa onde você cadastra clientes, produtos e pedidos, como Bling, Omie ou Tiny. A IA passa a trabalhar com esses dados.
            </p>
          </div>
          {temConexao && !celular && conectarOutro}
        </div>
        {temConexao && (
          <ul className={s.lista} aria-label="Seus sistemas" data-testid="integration-sistemas-lista">
            {conexoes.map((l) => (
              <LinhaDoSistema
                key={l.id}
                linha={l}
                passo={passos[l.id] ?? null}
                vagaDoMenu={algumComMenu}
                aoAbrir={abrirConversa}
                aoDesconectar={() => depoisDeDesconectar(l)}
                aoPerderConfirmacao={focarTituloSeCaiu}
              />
            ))}
          </ul>
        )}
        {semTabela ? (
          <p className={s.preparando} data-testid="integrations-sistemas-preparando">
            Esta parte ainda está sendo preparada. Volte em breve.
          </p>
        ) : temConexao ? (
          celular && <div className={s.rodape}>{conectarOutro}</div>
        ) : (
          <div className={s.rodape}>
            <BotaoLink to={linkDaConexao()} variante="principal" onClick={abrirConversa} data-testid="integrations-conectar-sistema">
              Conectar meu sistema
            </BotaoLink>
          </div>
        )}
        {/* Sempre presente: o leitor de tela só lê a mudança de uma região que já existia. */}
        <p className="sr-only" role="status" aria-live="polite" data-testid="integration-sistemas-aviso">{aviso}</p>
      </Cartao>
    </div>
  );
}
