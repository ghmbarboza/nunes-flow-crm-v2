import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PropsPlanejadorDoCRM } from "@/components/modelo/PlanejadorDoCRM";
import type { RascunhoDoModelo } from "@/lib/modeloDoCRM";

/**
 * O pior estado parcial da aprovação (vindo da revisão do banco): o funil
 * editado e o modelo entram, a etapa `pipeline` (com a marca `modelo`) falha, e
 * a pessoa escolhe "Seguir e ajustar depois". Depois, a conversa da atendente
 * roda o passo do funil: ela não pode trocar o funil que a pessoa aprovou.
 */
const { estado, gravado, planejador } = vi.hoisted(() => ({
  estado: { etapasNoBanco: ["Lead", "Proposta", "Fechado"] as string[] },
  gravado: { modelo: null as unknown, funil: null as string[] | null, ordem: [] as string[] },
  planejador: { props: null as PropsPlanejadorDoCRM | null },
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "user-1" } }) }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useOrganization: () => ({ data: { id: "org-1", business_sector: "servicos", name: "Oficina" }, isLoading: false }),
  useSetupProgress: () => ({ data: { completed_steps: ["voce", "empresa", "publico"] }, isLoading: false }),
  useApplyPipeline: () => ({
    mutateAsync: async ({ stages }: { stages: string[] }) => {
      gravado.ordem.push("funil");
      gravado.funil = stages;
      estado.etapasNoBanco = stages;
    },
  }),
  // A rede cai na última gravação.
  useSaveSetupStep: () => ({
    mutateAsync: async () => {
      gravado.ordem.push("etapa");
      throw new TypeError("Failed to fetch");
    },
  }),
  acrescentarMotivosDePerda: async () => 0,
}));
vi.mock("@/hooks/useModeloDoCRM", async (original) => ({
  ...(await original<typeof import("@/hooks/useModeloDoCRM")>()),
  useModeloDoCRM: () => ({ modelo: null, carregando: false }),
  useGuardarModeloDoCRM: () => ({
    mutateAsync: async (m: unknown) => {
      gravado.ordem.push("modelo");
      gravado.modelo = m;
    },
  }),
  useFunilAtual: () => ({ etapas: ["Lead", "Proposta", "Fechado"], negocios: 0, carregando: false, erro: false, reler: () => {} }),
}));
vi.mock("@/components/modelo/PlanejadorDoCRM", () => ({
  PlanejadorDoCRM: (p: PropsPlanejadorDoCRM) => {
    planejador.props = p;
    return (
      <div>
        <h1>x</h1>
        {p.saidaDoErro ? (
          <button data-testid="seguir" onClick={p.saidaDoErro.onClick}>
            {p.saidaDoErro.rotulo}
          </button>
        ) : null}
      </div>
    );
  },
}));

import { TelaModelo } from "@/components/setup/modelo/TelaModelo";
import { turno, turnoVale, type ContextoConversa } from "@/components/setup/conversa/roteiro";
import { funil } from "@/components/setup/conversa/acoes/funil";

const RASCUNHO: RascunhoDoModelo = {
  objetivos: ["vender"],
  principal: "vender",
  texto_livre: "",
  // O Dashboard em primeiro, como o planejador sempre entrega.
  areas: ["dashboard", "negocios", "contatos"],
  abre_em: "negocios",
};

beforeEach(() => {
  estado.etapasNoBanco = ["Lead", "Proposta", "Fechado"];
  gravado.modelo = null;
  gravado.funil = null;
  gravado.ordem = [];
  planejador.props = null;
});

describe("aprovação parcial + Seguir e ajustar depois", () => {
  it("a conversa da atendente mantém o funil que a pessoa aprovou", async () => {
    const onPronto = vi.fn();
    render(<TelaModelo onPronto={onPronto} />);
    act(() => planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: ["Minha etapa A", "Minha etapa B"] }));
    await waitFor(() => expect(screen.getByTestId("seguir")).toBeInTheDocument());

    // No banco: o funil editado e, depois dele, o modelo. A etapa e a marca não.
    expect(gravado.ordem).toEqual(["funil", "modelo", "etapa"]);
    expect(gravado.funil).toEqual(["Minha etapa A", "Minha etapa B"]);
    expect(gravado.modelo).toMatchObject({ versao: 1, areas: ["dashboard", "negocios", "contatos"] });
    // A tela não diz que nada foi guardado.
    expect(planejador.props!.erro).toBe("O seu CRM foi guardado, mas não consegui concluir este passo. Tente de novo.");

    fireEvent.click(screen.getByTestId("seguir"));
    expect(onPronto).toHaveBeenCalledTimes(1);

    // Mais tarde, a parte "atendente" da conversa, com o progresso sem `pipeline`
    // e a organização já com o `crm_model`.
    const ctx: ContextoConversa = {
      parte: "atendente",
      perfil: null,
      org: { id: "org-1", business_sector: "servicos", crm_model: gravado.modelo },
      agente: null,
      respostas: {},
      concluidas: ["voce", "empresa", "publico", "pulado:dados", "ia"],
      retomarEm: "pipeline",
    };
    expect(turnoVale(turno("pipeline.acao"), ctx)).toBe(true);

    const aplicar = vi.fn(async ({ stages }: { stages: string[] }) => ({ substituiu: true, etapas: stages.length }));
    const d = {
      ctx,
      falar: async () => {},
      mostrar: async () => "x",
      atualizar: () => {},
      perguntar: async () => ({ cancelada: true }),
      esperar: async () => {},
      encerrado: () => false,
      servicos: {
        org: () => ctx.org,
        funil: {
          aplicar,
          contarNegocios: async () => 0,
          etapasAtuais: async () => estado.etapasNoBanco,
          acrescentarMotivos: async () => 0,
        },
      },
    } as unknown as Parameters<typeof funil>[0];
    const r = await funil(d);
    expect(aplicar).not.toHaveBeenCalled();
    expect(estado.etapasNoBanco).toEqual(["Minha etapa A", "Minha etapa B"]);
    expect(r.resumo).toBe(
      "Mantive o funil do seu CRM: Minha etapa A e Minha etapa B. Se quiser outras etapas, é em Configurações › Funil.",
    );
  });
});
