import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useOrgId } from "@/hooks/useOrgId";
import { portasDaPlanilha } from "@/hooks/useImportacao";
import { sincronizarNoCrm } from "@/hooks/useCrmConnections";
import { criarMotorDeImportacao, type MotorDeImportacao } from "@/lib/importacaoSegundoPlano";
import { contagemEmTexto, entraramDoResumo, errosDoResumo, puladosDoResumo, textoDoAviso } from "@/lib/importacaoResumo";
import type { EstadoDaImportacao, PlanoDeImportacao } from "@/lib/importacaoTipos";

/**
 * O motor da importação desta aba, para as telas. Um só por aba (vive fora dos
 * componentes); quando a importação termina, atualiza as listas e avisa com um
 * toast.
 */
export interface ImportacaoEmSegundoPlano {
  estado: EstadoDaImportacao;
  /** false se já houver uma rodando nesta aba. */
  iniciar: (plano: PlanoDeImportacao) => boolean;
  limpar: () => void;
  /** Os ids de `imports` que esta aba está rodando agora (para o Histórico). */
  rodandoAqui: ReadonlySet<string>;
}

/**
 * As listas que uma importação muda (as do CRM entram pela última sincronização).
 * `reports` é o Painel e `tags`, as etiquetas que a importação cria: com o cache
 * que não envelhece, sem isso só mudam ao recarregar.
 */
const LISTAS = ["imports", "contacts", "companies", "deals", "activities", "crm-connections", "reports", "tags"];

const PARADA: EstadoDaImportacao = { fase: "parada" };
const NENHUMA: ReadonlySet<string> = new Set();

// Estado da aba, fora do React: a importação segue quando a tela que a começou sai.
let motor: MotorDeImportacao | null = null;
/** A sessão de quem começou a rodada atual: a linha de `imports` nasce com ela. */
let sessao: { orgId: string | null; userId: string | null } = { orgId: null, userId: null };
/** Quem avisar ao fim da rodada atual. Zera no fim, para avisar uma vez só. */
let rodada: { queryClient: QueryClient; orgId: string | null } | null = null;

/**
 * Fechar ou recarregar a aba mata a rodada (o motor vive nela): enquanto roda,
 * o navegador pede confirmação antes de sair.
 */
function segurarAba(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = "";
}
let abaSegura = false;
function segurarAbaEnquantoRoda(e: EstadoDaImportacao) {
  if (typeof window === "undefined") return;
  const rodando = e.fase === "rodando";
  if (rodando === abaSegura) return;
  abaSegura = rodando;
  if (rodando) window.addEventListener("beforeunload", segurarAba);
  else window.removeEventListener("beforeunload", segurarAba);
}

function aoMudar(e: EstadoDaImportacao) {
  segurarAbaEnquantoRoda(e);
  if (e.fase !== "concluida" && e.fase !== "falhou") return;
  const fim = rodada;
  rodada = null;
  if (!fim) return;
  for (const key of LISTAS) fim.queryClient.invalidateQueries({ queryKey: [key, fim.orgId] });
  const texto = textoDoAviso(e);
  if (e.fase === "falhou") toast.error(texto);
  // Concluída sem nada entrar não é sucesso: com erros, erro; tudo já estava
  // aqui, informação; sem nada para trazer, atenção.
  else if (!contagemEmTexto(entraramDoResumo(e.resumo))) {
    if (errosDoResumo(e.resumo) > 0) toast.error(texto);
    else if (puladosDoResumo(e.resumo) > 0) toast.info(texto);
    else toast.warning(texto);
  } else toast.success(texto);
}

function oMotor(): MotorDeImportacao {
  if (!motor) {
    motor = criarMotorDeImportacao({ ...portasDaPlanilha(() => sessao), sincronizar: sincronizarNoCrm });
    motor.assinar(aoMudar);
  }
  return motor;
}

const assinar = (fn: () => void) => oMotor().assinar(fn);
const lerEstado = () => oMotor().estado();
// No servidor não há importação: a aba é que roda.
const lerEstadoNoServidor = () => PARADA;

export function useImportacaoEmSegundoPlano(): ImportacaoEmSegundoPlano {
  const orgId = useOrgId();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const queryClient = useQueryClient();
  const estado = useSyncExternalStore(assinar, lerEstado, lerEstadoNoServidor);

  const iniciar = useCallback(
    (plano: PlanoDeImportacao) => {
      const m = oMotor();
      // Não troca a sessão nem o aviso de uma rodada que já está em curso.
      if (m.estado().fase === "rodando") return false;
      sessao = { orgId, userId };
      rodada = { queryClient, orgId };
      const comecou = m.iniciar(plano);
      if (!comecou) rodada = null;
      return comecou;
    },
    [orgId, userId, queryClient],
  );
  const limpar = useCallback(() => oMotor().limpar(), []);
  const rodandoAqui = useMemo<ReadonlySet<string>>(
    () => (estado.fase === "rodando" ? new Set(estado.importIds) : NENHUMA),
    [estado],
  );

  return { estado, iniciar, limpar, rodandoAqui };
}
