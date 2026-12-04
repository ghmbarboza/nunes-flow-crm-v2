import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Aviso } from "@/components/via/Aviso";
import { Botao } from "@/components/via/Botao";
import { Campo } from "@/components/via/Campo";
import type { Classes } from "@/components/via/cx";
import { useAuth } from "@/hooks/useAuth";
import { useCreateActivity } from "@/hooks/useActivities";
import { dataParaISO } from "@/lib/format";
import type { TarefaSugerida } from "@/lib/assistente/seuDia";
import { Escolha } from "./Escolha";
import { useDepoisDaAcao } from "./useDepoisDaAcao";
import estilos from "./SeuDia.module.css";

const s = estilos as Classes<"cartao" | "cartaoTitulo" | "cartaoAcoes" | "grupo" | "legenda" | "escolhasEmColuna">;

const DIA = /^\d{4}-\d{2}-\d{2}$/;

export const ERRO_SEM_TITULO = "Escreva o título da tarefa.";
export const ERRO_AO_CRIAR = "Não foi possível criar a tarefa. Tente de novo.";

export interface PropsDoCartaoTarefa {
  /** O rótulo da ação ("Criar tarefa"): o título do cartão. */
  titulo: string;
  sugestao: TarefaSugerida;
  aoCancelar: () => void;
  /** Depois de criar a tarefa, deixar a nota e avisar. */
  aoConcluir: () => void;
}

/**
 * O cartão "Criar tarefa" do Seu dia (spec, seção 1b): título, prazo e vínculo
 * já preenchidos e editáveis. Grava como o ActivityFormDialog: tipo task, do
 * próprio usuário, com o prazo pelo dataParaISO (meio-dia, sem trocar de dia).
 * Os nomes do vínculo vêm na sugestão: ler o negócio só para mostrá-los abriria
 * um canal em tempo real (o useDeal) a cada cartão.
 */
export function CartaoTarefa({ titulo, sugestao, aoCancelar, aoConcluir }: PropsDoCartaoTarefa) {
  const id = useId();
  const { user, profile } = useAuth();
  const criarTarefa = useCreateActivity();
  const depois = useDepoisDaAcao();

  const [texto, setTexto] = useState(sugestao.titulo);
  const [dia, setDia] = useState(sugestao.quando);
  const [comNegocio, setComNegocio] = useState(!!sugestao.negocioId);
  const [comContato, setComContato] = useState(!!sugestao.contatoId);
  const [erroDoTitulo, setErroDoTitulo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  // Trava síncrona: dois cliques antes do React redesenhar criariam duas tarefas.
  const salvandoAgora = useRef(false);
  const cabecalho = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    cabecalho.current?.focus();
  }, []);

  // Sem o nome, o vínculo diz só "Negócio" ou "Contato".
  const nomeDoNegocio = sugestao.negocioNome?.trim() || null;
  const nomeDoContato = sugestao.contatoNome?.trim() || null;

  // Esc fecha só o cartão: o painel em volta respeita a tecla já usada.
  const tecla = (ev: KeyboardEvent<HTMLFormElement>) => {
    if (ev.key !== "Escape" || ev.defaultPrevented) return;
    ev.preventDefault();
    aoCancelar();
  };

  const criar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (salvandoAgora.current) return;
    const tituloDaTarefa = texto.trim();
    if (!tituloDaTarefa) {
      setErroDoTitulo(ERRO_SEM_TITULO);
      return;
    }
    setErroDoTitulo(null);
    setErro(null);
    const negocioId = comNegocio ? sugestao.negocioId : null;
    const contatoId = comContato ? sugestao.contatoId : null;
    salvandoAgora.current = true;
    setSalvando(true);
    try {
      await criarTarefa.mutateAsync({
        type: "task",
        title: tituloDaTarefa,
        // Prazo é data pura: dataParaISO grava ao meio-dia e a tela de Tarefas mostra o mesmo dia.
        due_date: DIA.test(dia) ? dataParaISO(dia) : null,
        deal_id: negocioId,
        contact_id: contatoId,
        user_id: user?.id ?? undefined,
      });
    } catch {
      setErro(ERRO_AO_CRIAR);
      salvandoAgora.current = false;
      setSalvando(false);
      return;
    }
    await depois({ acao: { tipo: "tarefa" }, negocioId, contatoId });
    salvandoAgora.current = false;
    setSalvando(false);
    aoConcluir();
  };

  const temVinculo = !!sugestao.negocioId || !!sugestao.contatoId;

  return (
    <form
      className={s.cartao}
      onSubmit={(ev) => void criar(ev)}
      onKeyDown={tecla}
      noValidate
      aria-labelledby={`${id}-titulo`}
      data-testid="seu-dia-cartao-tarefa"
    >
      <h5 id={`${id}-titulo`} ref={cabecalho} tabIndex={-1} className={s.cartaoTitulo}>
        {titulo}
      </h5>
      <Campo
        id={`${id}-texto`}
        rotulo="Título"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          if (erroDoTitulo) setErroDoTitulo(null);
        }}
        erro={erroDoTitulo ?? undefined}
        data-testid="seu-dia-tarefa-titulo"
      />
      <Campo
        id={`${id}-dia`}
        rotulo="Prazo"
        type="date"
        value={dia}
        onChange={(e) => setDia(e.target.value)}
        data-testid="seu-dia-tarefa-prazo"
      />
      {temVinculo ? (
        // O nome do negócio e do contato: a telemetria não leva o rótulo dos cliques daqui.
        <fieldset className={s.grupo} data-via-mask>
          <legend className={s.legenda}>Vínculo</legend>
          <div className={s.escolhasEmColuna}>
            {sugestao.negocioId ? (
              <Escolha tipo="checkbox" marcado={comNegocio} aoMudar={setComNegocio} testId="seu-dia-tarefa-negocio">
                {nomeDoNegocio ? `Negócio: ${nomeDoNegocio}` : "Negócio"}
              </Escolha>
            ) : null}
            {sugestao.contatoId ? (
              <Escolha tipo="checkbox" marcado={comContato} aoMudar={setComContato} testId="seu-dia-tarefa-contato">
                {nomeDoContato ? `Contato: ${nomeDoContato}` : "Contato"}
              </Escolha>
            ) : null}
          </div>
        </fieldset>
      ) : null}
      {erro ? (
        <Aviso tom="erro" compacto>
          {erro}
        </Aviso>
      ) : null}
      <div className={s.cartaoAcoes}>
        {/* Sem a organização o insert é recusado: espera o perfil, como o ActivityFormDialog. */}
        <Botao type="submit" carregando={salvando} disabled={!profile?.org_id} data-testid="seu-dia-tarefa-criar">
          Criar
        </Botao>
        <Botao variante="discreto" onClick={aoCancelar} data-testid="seu-dia-tarefa-cancelar">
          Cancelar
        </Botao>
      </div>
    </form>
  );
}
