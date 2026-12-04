import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConversaSetup } from "./ConversaSetup";
import { sistemaDeOrigemDe } from "./useConversa";
import { reiniciarFerramentasDoBanco, relerFerramentas, type LinhaFerramenta } from "@/lib/ferramentaExterna";
import type { BancoFalso } from "@/lib/ferramentaExterna.falso";
import type { CrmConnection } from "@/hooks/useCrmConnections";

// vi.mock é içado: tudo que as fábricas usam vem de vi.hoisted.
const { atualizarPerfil, refreshProfile, atualizarOrg, salvarEtapa, pularEtapa, estado, ferramentas, fimDaChave, funilEspera } = vi.hoisted(() => ({
  /** Enquanto houver promessa aqui, o funil de mentira fica trabalhando. */
  funilEspera: { promessa: null as Promise<void> | null },
  /** Como cada pedido de chave da atendente de mentira terminou. */
  fimDaChave: [] as string[],
  // ferramentas_da_empresa em memória (src/lib/ferramentaExterna.falso.ts): começa vazia.
  ferramentas: { banco: null as BancoFalso | null },
  atualizarPerfil: vi.fn(),
  refreshProfile: vi.fn(),
  atualizarOrg: vi.fn(),
  salvarEtapa: vi.fn(),
  pularEtapa: vi.fn(),
  estado: {
    org: { id: "org-1", name: "", business_sector: null, setup_completed: false } as Record<string, unknown>,
    progresso: { org_id: "org-1", completed_steps: [] as string[], current_step: "voce" },
    perfil: { full_name: "Ana Souza", phone: null } as { full_name: string | null; phone: string | null },
    /** As conexões de CRM da org (`useCrmConnections`). */
    crm: [] as { provider: string; status: string; last_sync_at: string | null; created_at: string }[],
    /** A empresa tem a chave da Anthropic (`useTemChaveDaIA`). */
    temChave: false as boolean | undefined,
  },
}));

vi.mock("@/integrations/supabase/client", async () => {
  const { criarBancoFalso } = await import("@/lib/ferramentaExterna.falso");
  ferramentas.banco = criarBancoFalso();
  return {
    supabase: {
      from: (tabela: string) =>
        tabela === "ferramentas_da_empresa"
          ? ferramentas.banco!.from(tabela)
          : { update: (patch: unknown) => ({ eq: () => atualizarPerfil(patch) }) },
    },
  };
});
vi.mock("@/hooks/useCrmConnections", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useCrmConnections")>()),
  useCrmConnections: () => ({ data: estado.crm, isLoading: false }),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "u1" }, profile: estado.perfil, refreshProfile, isAdmin: true }),
}));
vi.mock("@/hooks/useChaveDaIA", () => ({
  useTemChaveDaIA: () => ({ data: estado.temChave, isLoading: false }),
}));
vi.mock("@/hooks/useAIConfig", () => ({ useAIConfig: () => ({ data: null, isLoading: false }) }));
vi.mock("@/hooks/useSetup", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/useSetup")>();
  return {
    ...real,
    useOrganization: () => ({ data: estado.org, isLoading: false }),
    useSetupProgress: () => ({ data: estado.progresso, isLoading: false }),
    useUpdateOrganization: () => ({ mutateAsync: atualizarOrg }),
    useSaveSetupStep: () => ({ mutateAsync: salvarEtapa }),
    useSkipSetupStep: () => ({ mutateAsync: pularEtapa }),
  };
});
// Os serviços reais puxam meia aplicação (React Query, rotas); aqui só interessa o
// motor. A chave fica: o pedido abre o diálogo de verdade, pelo motor.
vi.mock("./servicos", () => ({
  useServicos: ({ pedirChave }: { pedirChave: () => Promise<string> }) => ({ chave: { tem: () => estado.temChave ?? null, pedir: pedirChave } }),
}));
// O cartão da chave fala com o cofre e tem testes próprios: aqui, o resultado e o "Continuar".
vi.mock("@/components/setup/telas/ChaveDaIA", () => ({
  ChaveDaIA: ({ onContinuar, onEstado }: { onContinuar: () => void; onEstado?: (e: string) => void }) => (
    <div data-testid="setup-chave">
      <button type="button" onClick={() => onEstado?.("resultado")}>resultado</button>
      <button type="button" onClick={onContinuar}>continuar</button>
    </div>
  ),
}));
// As ações têm testes próprios (acoes/acoes.test.ts): aqui cada uma vira uma
// pergunta de mentira, respondida pela mesma caixa de texto da conversa.
vi.mock("./acoes", async () => {
  const { interpretarEscolha } = await import("./interpretar");
  type Op = { valor: string; rotulo: string };
  type D = {
    perguntar: (p: string, o: Record<string, unknown>) => Promise<{ opcao?: string; texto: string; cancelada?: boolean }>;
    falar: (t: string) => Promise<void>;
    encerrado: () => boolean;
    servicos: { chave: { pedir: () => Promise<string> } };
  };
  return {
    ACOES: {
      negocio: async (d: D) => {
        const r = await d.perguntar("stub negócio?", { multilinha: true, testid: "stub-negocio" });
        if (r.cancelada) return {};
        await d.falar("Perfeito.");
        return { etapasTambem: ["voce", "publico"] };
      },
      // "chave" faz o que a atendente de verdade faz sem a chave: pede pelo diálogo e pergunta de novo.
      atendente: async (d: D) => {
        for (;;) {
          const r = await d.perguntar("stub atendente?", {
            opcoes: [{ valor: "sim", rotulo: "Concluir" }, { valor: "depois", rotulo: "Pular" }, { valor: "chave", rotulo: "Chave" }],
            // A leitura própria da pergunta (como a da chave na atendente de verdade): uma frase só dela.
            interpretar: (texto: string, opcoes: Op[]) => (texto === "pela regra da pergunta" ? opcoes[0] : interpretarEscolha(texto, opcoes)),
            testid: "stub-atendente",
          });
          if (r.cancelada) return {};
          if (r.opcao === "chave") {
            const fim = await d.servicos.chave.pedir();
            fimDaChave.push(fim);
            if (d.encerrado()) return {};
            await d.falar(`chave: ${fim}`);
            continue;
          }
          return r.opcao === "depois" ? { pulou: true, resumo: "atendente depois." } : { resumo: "atendente feito." };
        }
      },
      funil: async () => {
        if (funilEspera.promessa) await funilEspera.promessa;
        return { resumo: "funil feito." };
      },
    },
  };
});

const falas = () => screen.getAllByTestId("conversa-fala").map((e) => e.textContent);
const respostas = () => screen.queryAllByTestId("conversa-resposta").map((e) => e.textContent);
/** Escreve no campo ativo e dá Enter: a única forma de responder. */
const responder = async (testid: string, texto: string) => {
  const campo = await screen.findByTestId(testid);
  fireEvent.change(campo, { target: { value: texto } });
  fireEvent.keyDown(campo, { key: "Enter" });
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  atualizarPerfil.mockResolvedValue({ error: null });
  atualizarOrg.mockResolvedValue(undefined);
  salvarEtapa.mockResolvedValue(undefined);
  pularEtapa.mockResolvedValue(undefined);
  estado.org = { id: "org-1", name: "", business_sector: null, setup_completed: false };
  estado.progresso = { org_id: "org-1", completed_steps: [], current_step: "voce" };
  estado.perfil = { full_name: "Ana Souza", phone: null };
  estado.crm = [];
  estado.temChave = false;
  funilEspera.promessa = null;
  fimDaChave.length = 0;
  ferramentas.banco?.limpar();
  reiniciarFerramentasDoBanco();
});

/** O negócio já fechado: a visita da atendente, depois dos dados. */
const NEGOCIO = ["voce", "empresa", "publico"];
/** Um modelo como fica em `organizations.crm_model` (o que `lerModelo` aceita). */
const MODELO_GUARDADO = {
  versao: 1,
  objetivos: ["vender"],
  principal: "vender",
  texto_livre: "",
  areas: ["negocios", "contatos"],
  abre_em: "negocios",
  aprovado_em: "2026-11-10T18:00:00.000Z",
  aprovado_por: "u1",
};
const OI = "Oi, Ana! Vou deixar o Flow CRM pronto com você. São poucas perguntas, e você pode responder do seu jeito.";
const PASSAGEM = "Agora quero entender para que você vai usar o CRM, para montar tudo do seu jeito.";
const rotulosDoPainel = () => screen.getAllByTestId(/^conversa-painel-(voce|empresa|publico|pipeline|ia)$/).map((e) => e.getAttribute("data-testid")!.replace("conversa-painel-", ""));

describe("ConversaSetup, parte do negócio", () => {
  it("abre com o oi, já pelo nome do cadastro, e vai direto à primeira pergunta, sem clique e sem gravar nada", async () => {
    render(<ConversaSetup parte="negocio" onTerminar={vi.fn()} atraso={0} />);
    await screen.findByTestId("stub-negocio");
    expect(falas()[0]).toBe(OI);
    expect(screen.queryByTestId("setup-voce-nome")).not.toBeInTheDocument();
    expect(screen.getByTestId("setup-step-empresa")).toBeInTheDocument();
    expect(respostas()).toEqual([]);
    expect(atualizarPerfil).not.toHaveBeenCalled();
    expect(salvarEtapa).not.toHaveBeenCalled();
    // Nenhuma lista de opções, ícone ou botão além do envio redondo.
    expect(screen.getByTestId("setup-conversa").querySelector("ol, ul")).toBeNull();
    for (const svg of screen.getByTestId("setup-conversa").querySelectorAll("svg")) expect(svg.closest('[data-testid="conversa-enviar"]')).not.toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    // O diálogo da chave só existe quando a atendente pede.
    expect(screen.queryByTestId("conversa-chave")).not.toBeInTheDocument();
    // O campo da pergunta mora na pílula da base, com o rosto da assistente no cabeçalho.
    expect(screen.getByTestId("conversa-campo")).toContainElement(screen.getByTestId("stub-negocio"));
    expect(screen.getByTestId("conversa-chat")).toHaveAttribute("id", "chat-painel");
    expect(document.getElementById("chat-avatar")).toContainElement(screen.getByTestId("conversa-avatar"));
    // O nome do cadastro já é sabido: "Você" aparece aprendido, e a contagem é só desta visita (Empresa e Público).
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 1 de 2");
    expect(screen.getByTestId("conversa-painel-voce")).toHaveAttribute("data-situacao", "feito");
    expect(screen.getByTestId("conversa-painel-voce")).toHaveTextContent("Aprendido");
    // A parte atual vem de um efeito depois do turno: sob carga, chega um render depois do campo.
    await waitFor(() => expect(screen.getByTestId("conversa-painel-empresa")).toHaveAttribute("data-situacao", "atual"));
    expect(screen.getByTestId("conversa-painel-conta")).toHaveTextContent("1 de 5");
    // Ela não "acabou de aprender" o nome: já sabia.
    expect(screen.getByTestId("conversa-painel-ultimo")).toHaveTextContent("Já sei · Você");
  });

  it("o painel tem os cinco itens na ordem nova: Você, Empresa, Público, Seu CRM e Atendente", async () => {
    render(<ConversaSetup parte="negocio" onTerminar={vi.fn()} atraso={0} />);
    await screen.findByTestId("stub-negocio");
    expect(rotulosDoPainel()).toEqual(["voce", "empresa", "publico", "pipeline", "ia"]);
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveTextContent("Seu CRM");
    expect(screen.getByTestId("conversa-painel-ia")).toHaveTextContent("Atendente");
    expect(screen.getByTestId("conversa-painel")).not.toHaveTextContent("Funil");
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveAttribute("data-situacao", "pendente");
  });

  it("na ordem nova (canal gravado ou pulado, current_step em “voz”), a conta nova ouve o oi, nunca o bem-vindo de volta", async () => {
    for (const completed_steps of [["canal"], ["pulado:canal"]]) {
      estado.progresso = { org_id: "org-1", completed_steps, current_step: "voz" };
      const { unmount } = render(<ConversaSetup parte="negocio" onTerminar={vi.fn()} atraso={0} />);
      await screen.findByTestId("stub-negocio");
      expect(falas()[0]).toBe(OI);
      expect(screen.queryByText(/Bem-vindo de volta/)).not.toBeInTheDocument();
      expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 1 de 2");
      unmount();
    }
  });

  it("conta nova: responde o negócio, ouve “Perfeito.” e a passagem, e a parte termina sem tocar na atendente nem no funil", async () => {
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="negocio" onTerminar={onTerminar} atraso={0} />);

    // A ação fecha "empresa" e também "voce" e "publico".
    await responder("stub-negocio", "Somos a Pet da Vila, banho e tosa.");
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalledWith({ step: "empresa" }));
    expect(salvarEtapa).toHaveBeenCalledWith({ step: "voce" });
    expect(salvarEtapa).toHaveBeenCalledWith({ step: "publico" });
    expect(respostas()).toEqual(["Somos a Pet da Vila, banho e tosa."]);

    await waitFor(() => expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-chat", "fechando"));
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(falas().slice(-2)).toEqual(["Perfeito.", PASSAGEM]);
    // Nada da segunda visita: nem a atendente, nem o funil, nem a pergunta do sistema.
    expect(screen.queryByTestId("stub-atendente")).not.toBeInTheDocument();
    expect(screen.queryByTestId("setup-sistema")).not.toBeInTheDocument();
    expect(falas()).not.toContain("funil feito.");
    expect(salvarEtapa.mock.calls.map((c) => c[0].step).sort()).toEqual(["empresa", "publico", "voce"]);
    expect(pularEtapa).not.toHaveBeenCalled();
    // O chat guarda a conversa inteira, como no WhatsApp: a troca anterior continua legível.
    expect(screen.getByText(/Vou deixar o Flow CRM/)).toBeInTheDocument();
    // O painel mostra só o que já se sabe, nunca o que foi respondido.
    expect(screen.getByTestId("conversa-painel")).not.toHaveTextContent("Pet da Vila");
    // No fim da primeira parte: nada para responder, e o cabeçalho diz o que vem.
    expect(screen.getByTestId("conversa-enviar")).toBeDisabled();
    expect(screen.getByTestId("conversa-campo").querySelector("input")).toHaveAttribute("placeholder", "Primeira parte completa");
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Primeira parte completa");
    expect(screen.getByTestId("conversa-estado")).toHaveTextContent("pronta para montar o seu CRM");
    expect(screen.getByTestId("conversa-painel-conta")).toHaveTextContent("3 de 5");
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveAttribute("data-situacao", "pendente");
    expect(screen.getByTestId("conversa-painel-ia")).toHaveAttribute("data-situacao", "pendente");
  });

  it("reaberta com o negócio pela metade: bem-vindo de volta, e segue do negócio", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: ["voce"], current_step: "empresa" };
    render(<ConversaSetup parte="negocio" retomada onTerminar={vi.fn()} atraso={0} />);
    await screen.findByTestId("stub-negocio");
    expect(falas()[0]).toBe("Bem-vindo de volta, Ana! Paramos em “Seu negócio”; vamos continuar de lá.");
  });

  it("sem nome no cadastro, pergunta o nome primeiro (texto livre); erro ao gravar devolve a pergunta com o texto", async () => {
    estado.perfil = { full_name: null, phone: null };
    atualizarPerfil.mockResolvedValueOnce({ error: new Error("Sem conexão") });
    render(<ConversaSetup parte="negocio" onTerminar={vi.fn()} atraso={0} />);
    expect((await screen.findAllByTestId("conversa-fala"))[0].textContent).toContain("Oi! Vou deixar o Flow CRM pronto");
    // Sem nome sabido, a contagem tem as três partes do negócio.
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 1 de 3");
    await responder("setup-voce-nome", "Bia");
    await waitFor(() => expect(falas().at(-1)).toBe("Não consegui salvar (Sem conexão). Vamos tentar de novo?"));
    const campo = await screen.findByTestId("setup-voce-nome");
    expect(campo).toHaveValue("Bia");
    expect(salvarEtapa).not.toHaveBeenCalled();
    fireEvent.keyDown(campo, { key: "Enter" });
    await waitFor(() => expect(atualizarPerfil).toHaveBeenCalledTimes(2));
    expect(atualizarPerfil).toHaveBeenLastCalledWith(expect.objectContaining({ full_name: "Bia" }));
    expect(refreshProfile).toHaveBeenCalled();
    await screen.findByTestId("stub-negocio");
    expect(falas()).toContain("Prazer, Bia!");
    expect(screen.getByTestId("setup-conversa").querySelector("ol, ul")).toBeNull();
    // O painel: "Você" aprendido, "Empresa" sendo perguntada agora, e o nome não aparece nele.
    expect(screen.queryByTestId("setup-trilha")).not.toBeInTheDocument();
    expect(screen.getByTestId("conversa-painel-voce")).toHaveAttribute("data-situacao", "feito");
    expect(screen.getByTestId("conversa-painel-voce")).toHaveTextContent("Aprendido");
    // A parte atual vem de um efeito depois do turno: sob carga, chega um render depois do campo.
    await waitFor(() => expect(screen.getByTestId("conversa-painel-empresa")).toHaveAttribute("data-situacao", "atual"));
    expect(screen.getByTestId("conversa-painel-empresa")).toHaveTextContent("Perguntando agora…");
    expect(screen.getByTestId("conversa-painel-ia")).toHaveTextContent("Ainda não sei");
    expect(screen.getByTestId("conversa-painel-conta")).toHaveTextContent("1 de 5");
    expect(screen.getByTestId("conversa-painel-ultimo")).toHaveTextContent("Acabei de aprender · Você");
    expect(screen.getByTestId("conversa-painel")).not.toHaveTextContent("Bia");
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 2 de 3");
  });

  it("o botão redondo envia: desabilitado sem texto, envia o que foi escrito", async () => {
    render(<ConversaSetup parte="negocio" onTerminar={vi.fn()} atraso={0} />);
    const campo = await screen.findByTestId("stub-negocio");
    const enviar = screen.getByTestId("conversa-enviar");
    expect(enviar).toBeDisabled();
    fireEvent.change(campo, { target: { value: "Clínica de estética em Curitiba" } });
    expect(enviar).toBeEnabled();
    fireEvent.click(enviar);
    await waitFor(() => expect(respostas()).toEqual(["Clínica de estética em Curitiba"]));
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalledWith({ step: "empresa" }));
    expect(screen.getByTestId("conversa-painel")).not.toHaveTextContent("Clínica");
  });
});

describe("ConversaSetup, parte da atendente", () => {
  it("chegando dos dados com o CRM aprovado: a volta, a atendente, sem funil, a pergunta do sistema e a despedida do canal", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO, "modelo", "pipeline", "dados"], current_step: "ia" };
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="atendente" onTerminar={onTerminar} atraso={0} />);
    await screen.findByTestId("stub-atendente");
    expect(falas()[0]).toBe("Voltei, Ana. Falta pouco.");
    expect(screen.getByTestId("setup-step-ia")).toBeInTheDocument();
    // A contagem é desta visita: só a atendente (o CRM já está aprovado).
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 1 de 1");
    expect(screen.getByTestId("conversa-painel-conta")).toHaveTextContent("4 de 5");
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveAttribute("data-situacao", "feito");
    // A parte atual vem de um efeito depois do turno: sob carga, chega um render depois do campo.
    await waitFor(() => expect(screen.getByTestId("conversa-painel-ia")).toHaveAttribute("data-situacao", "atual"));
    await responder("stub-atendente", "Concluir");
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalledWith({ step: "ia" }));

    // Sem funil: a pergunta do sistema vem logo, e não mexe na contagem.
    await screen.findByTestId("setup-sistema");
    expect(falas()).not.toContain("funil feito.");
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 1 de 1");
    expect(screen.getByTestId("conversa-painel-conta")).toHaveTextContent("5 de 5");
    await responder("setup-sistema", "não usamos");

    await waitFor(() => expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-chat", "fechando"));
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(falas().at(-1)).toBe("Pronto, aprendi o essencial. Agora falta o canal por onde os clientes vão falar com a atendente.");
    expect(salvarEtapa.mock.calls.map((c) => c[0].step)).toEqual(["ia"]);
    expect(screen.getByTestId("conversa-enviar")).toBeDisabled();
    expect(screen.getByTestId("conversa-campo").querySelector("input")).toHaveAttribute("placeholder", "Conversa completa");
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Conversa completa");
    expect(screen.getByTestId("conversa-estado")).toHaveTextContent("pronta para o canal");
  });

  it("a pergunta com leitura própria (`interpretar`): o motor usa a dela, não a de sempre", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO, "pipeline"], current_step: "ia" };
    render(<ConversaSetup parte="atendente" onTerminar={vi.fn()} atraso={0} />);
    await responder("stub-atendente", "pela regra da pergunta");
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalledWith({ step: "ia" }));
    expect(respostas()).toContain("Concluir");
  });

  it("chegando dos dados sem nome no cadastro: “Voltei. Falta pouco.”", async () => {
    estado.perfil = { full_name: null, phone: null };
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO, "pipeline"], current_step: "ia" };
    render(<ConversaSetup parte="atendente" onTerminar={vi.fn()} atraso={0} />);
    await screen.findByTestId("stub-atendente");
    expect(falas()[0]).toBe("Voltei. Falta pouco.");
    expect(screen.queryByTestId("setup-voce-nome")).not.toBeInTheDocument();
  });

  it("com o funil aberto (seguiu sem guardar o modelo): o funil roda depois da atendente, como antes, e a contagem tem os dois", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO, "dados"], current_step: "ia" };
    let soltarFunil = () => {};
    funilEspera.promessa = new Promise<void>((r) => (soltarFunil = r));
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="atendente" onTerminar={onTerminar} atraso={0} />);
    await screen.findByTestId("stub-atendente");
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 1 de 2");
    await responder("stub-atendente", "Concluir");

    // O funil trabalhando: a contagem já está nele, mas "Seu CRM" não é perguntado aqui.
    await waitFor(() => expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 2 de 2"));
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveAttribute("data-situacao", "pendente");
    expect(screen.getByTestId("conversa-painel-pipeline")).not.toHaveTextContent("Perguntando agora…");
    act(() => soltarFunil());

    await screen.findByTestId("setup-sistema");
    expect(falas()).toEqual(expect.arrayContaining(["atendente feito.", "funil feito."]));
    expect(falas().indexOf("funil feito.")).toBeGreaterThan(falas().indexOf("atendente feito."));
    expect(salvarEtapa.mock.calls.map((c) => c[0].step)).toEqual(["ia", "pipeline"]);
    // A contagem da visita tem o funil; o painel não diz que o CRM foi aprendido (não houve modelo).
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 2 de 2");
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveAttribute("data-situacao", "pendente");
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveTextContent("Ainda não sei");
    expect(screen.getByTestId("conversa-painel-ultimo")).toHaveTextContent("Acabei de aprender · Atendente");
    expect(screen.getByTestId("conversa-painel-conta")).toHaveTextContent("4 de 5");
    await responder("setup-sistema", "não");
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Conversa completa");
    expect(screen.getByTestId("conversa-painel-pipeline")).not.toHaveTextContent("Aprendido");
  });

  it("com o funil aberto e o modelo já guardado (o último passo da aprovação falhou): quando o funil fecha, “Seu CRM” conta como aprendido", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO, "dados"], current_step: "ia" };
    estado.org = { id: "org-1", name: "", business_sector: null, setup_completed: false, crm_model: MODELO_GUARDADO };
    let soltarFunil = () => {};
    funilEspera.promessa = new Promise<void>((r) => (soltarFunil = r));
    render(<ConversaSetup parte="atendente" onTerminar={vi.fn()} atraso={0} />);
    await screen.findByTestId("stub-atendente");
    await responder("stub-atendente", "Concluir");
    await waitFor(() => expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 2 de 2"));
    // Enquanto o funil não fecha, ainda não conta (e não é perguntado aqui).
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveAttribute("data-situacao", "pendente");
    expect(screen.getByTestId("conversa-painel-pipeline")).not.toHaveTextContent("Perguntando agora…");
    act(() => soltarFunil());

    await screen.findByTestId("setup-sistema");
    await waitFor(() => expect(screen.getByTestId("conversa-painel-pipeline")).toHaveAttribute("data-situacao", "feito"));
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveTextContent("Aprendido");
    expect(screen.getByTestId("conversa-painel-conta")).toHaveTextContent("5 de 5");
  });

  it("retomada com o funil fechado e sem a marca: “Seu CRM” só conta como aprendido quando o modelo está guardado", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO, "dados", "pipeline"], current_step: "ia" };
    const primeira = render(<ConversaSetup parte="atendente" retomada onTerminar={vi.fn()} atraso={0} />);
    await screen.findByTestId("stub-atendente");
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveAttribute("data-situacao", "pendente");
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveTextContent("Ainda não sei");
    expect(screen.getByTestId("conversa-painel-ultimo")).toHaveTextContent("Acabei de aprender · Público");
    expect(screen.getByTestId("conversa-painel-conta")).toHaveTextContent("3 de 5");
    primeira.unmount();

    estado.org = { id: "org-1", name: "", business_sector: null, setup_completed: false, crm_model: MODELO_GUARDADO };
    render(<ConversaSetup parte="atendente" retomada onTerminar={vi.fn()} atraso={0} />);
    await screen.findByTestId("stub-atendente");
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveAttribute("data-situacao", "feito");
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveTextContent("Aprendido");
    expect(screen.getByTestId("conversa-painel-ultimo")).toHaveTextContent("Acabei de aprender · Seu CRM");
    expect(screen.getByTestId("conversa-painel-conta")).toHaveTextContent("4 de 5");
  });

  it("reaberta na atendente: bem-vindo de volta, e “pular” numa ação marca a etapa como pulada", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: NEGOCIO, current_step: "ia" };
    estado.org = { id: "org-1", name: "Pet da Vila", business_sector: "outro:pet shop" };
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="atendente" retomada onTerminar={onTerminar} atraso={0} />);
    await screen.findByTestId("stub-atendente");
    expect(falas()[0]).toBe("Bem-vindo de volta, Ana! Paramos em “Atendente”; vamos continuar de lá.");
    for (const e of NEGOCIO) expect(screen.getByTestId(`conversa-painel-${e}`)).toHaveAttribute("data-situacao", "feito");
    // A parte atual vem de um efeito depois do turno: sob carga, chega um render depois do campo.
    await waitFor(() => expect(screen.getByTestId("conversa-painel-ia")).toHaveAttribute("data-situacao", "atual"));
    expect(screen.getByTestId("conversa-painel-pipeline")).toHaveAttribute("data-situacao", "pendente");
    expect(screen.getByTestId("conversa-painel-conta")).toHaveTextContent("3 de 5");
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Pergunta 1 de 2");
    await responder("stub-atendente", "pular");
    await waitFor(() => expect(pularEtapa).toHaveBeenCalledWith({ step: "ia" }));
    // Pulada conta como fechada, mas o painel não finge que aprendeu.
    await waitFor(() => expect(screen.getByTestId("conversa-painel-ia")).toHaveTextContent("Fica para depois"));
    await waitFor(() => expect(within(screen.getByTestId("conversa-atual")).getByText("atendente depois.")).toBeInTheDocument());
    await responder("setup-sistema", "Não");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled(), { timeout: 2000 });
    expect(salvarEtapa).not.toHaveBeenCalledWith({ step: "ia" });
  });

  it("movimento reduzido: no fim a conversa sai direto, sem recolher o chat (canal já fechado: a despedida fala do preparo)", async () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({ ...original(q), matches: q.includes("reduced-motion") })) as typeof window.matchMedia;
    try {
      estado.progresso = { org_id: "org-1", completed_steps: ["canal", ...NEGOCIO, "ia"], current_step: "pipeline" };
      const onTerminar = vi.fn();
      render(<ConversaSetup parte="atendente" onTerminar={onTerminar} atraso={0} />);
      await responder("setup-sistema", "Não");
      await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId("conversa-chat")).toHaveAttribute("data-chat", "aberto");
      expect(falas().at(-1)).toBe("Pronto, aprendi o essencial. Vou preparar tudo agora.");
      expect(screen.getByTestId("conversa-estado")).toHaveTextContent("pronta para preparar");
    } finally {
      window.matchMedia = original;
    }
  });

  describe("a chave pedida pela atendente (diálogo fora dos balões)", () => {
    const ateAAtendente = () => {
      estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO, "pipeline"], current_step: "ia" };
      return render(<ConversaSetup parte="atendente" onTerminar={vi.fn()} atraso={0} />);
    };

    it("“chave” abre o diálogo; “Fazer depois” fecha e a atendente segue com “depois”", async () => {
      ateAAtendente();
      await responder("stub-atendente", "chave");
      const dialogo = await screen.findByRole("dialog", { name: "Ligue a IA da sua atendente" });
      expect(dialogo).toHaveAttribute("data-testid", "conversa-chave");
      fireEvent.click(screen.getByTestId("conversa-chave-depois"));
      await waitFor(() => expect(falas().at(-1)).toBe("chave: depois"));
      expect(screen.queryByTestId("conversa-chave")).not.toBeInTheDocument();
      expect(fimDaChave).toEqual(["depois"]);
      // A pergunta volta, pela mesma caixa.
      await screen.findByTestId("stub-atendente");
    });

    it("com a chave guardada, o “Continuar” do cartão fecha com “guardada”", async () => {
      ateAAtendente();
      await responder("stub-atendente", "chave");
      await screen.findByTestId("conversa-chave");
      fireEvent.click(screen.getByRole("button", { name: "resultado" }));
      expect(screen.queryByTestId("conversa-chave-depois")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "continuar" }));
      await waitFor(() => expect(falas().at(-1)).toBe("chave: guardada"));
      expect(fimDaChave).toEqual(["guardada"]);
    });

    it("a tela sai com o diálogo aberto: o pedido resolve “depois”, e ninguém fica esperando", async () => {
      const { unmount } = ateAAtendente();
      await responder("stub-atendente", "chave");
      await screen.findByTestId("conversa-chave");
      unmount();
      await waitFor(() => expect(fimDaChave).toEqual(["depois"]));
    });
  });

  it("quem trouxe os dados também ouve a pergunta do sistema (sem sistema de origem, o texto de sempre)", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: ["dados", "funil:planilha", ...NEGOCIO, "ia"], current_step: "pipeline" };
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="atendente" onTerminar={onTerminar} atraso={0} />);
    await screen.findByTestId("setup-sistema");
    expect(falas()).toContain("funil feito.");
    expect(falas().at(-1)).toBe("Uma última pergunta: você usa algum sistema para cadastrar clientes, produtos ou pedidos? Por exemplo, Bling, Omie ou Tiny.");
    await responder("setup-sistema", "não");
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(falas().at(-1)).toBe("Pronto, aprendi o essencial. Agora falta o canal por onde os clientes vão falar com a atendente.");
  });

  it("dados vindos de um CRM conectado: a pergunta é “além do …”, com o nome do CRM mais recente", async () => {
    // Conectados (`connected`), nenhum sincronizado ainda: vale o mais recente.
    estado.crm = [
      { provider: "hubspot", status: "connected", last_sync_at: null, created_at: "2026-11-01T10:00:00.000Z" },
      { provider: "pipedrive", status: "connected", last_sync_at: null, created_at: "2026-11-05T10:00:00.000Z" },
    ];
    estado.progresso = { org_id: "org-1", completed_steps: ["dados", "funil:pipedrive", ...NEGOCIO, "ia"], current_step: "pipeline" };
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="atendente" onTerminar={onTerminar} atraso={0} />);
    await screen.findByTestId("setup-sistema");
    expect(falas().at(-1)).toBe("Uma última pergunta: além do Pipedrive, você usa algum sistema para cadastrar produtos ou pedidos? Por exemplo, Bling, Omie ou Tiny.");
    await responder("setup-sistema", "Sim, o Bling");
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(falas()).toContain("Anotado: Bling. Depois do tour, eu te guio para conectar. Leva uns 10 minutos.");
  });

  it("o sistema respondido já está conectado: a conversa diz isso em vez de prometer o guia", async () => {
    ferramentas.banco!.linhas.push({
      id: "00000000-0000-4000-8000-0000000000a1", org_id: "org-1", nome: "Bling", tipo: "erp", sistema: "bling", origem: "conversa", status: "conectada",
      webhook_endpoint_id: "ep-1", created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z",
    });
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO, "ia"], current_step: "pipeline" };
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="atendente" onTerminar={onTerminar} atraso={0} />);
    await screen.findByTestId("setup-sistema");
    // O sistema conectado também é a origem dos dados.
    await waitFor(() => expect(falas().at(-1)).toMatch(/^Uma última pergunta: além do Bling, /));
    await responder("setup-sistema", "uso o bling erp");
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(falas()).toContain("A conexão com o Bling já está pronta.");
    expect(falas().join(" ")).not.toContain("Anotado");
    expect(ferramentas.banco!.linhas).toHaveLength(1);
    expect(ferramentas.banco!.linhas[0]).toMatchObject({ status: "conectada" });
  });
});

describe("ConversaSetup, a pergunta do sistema e o banco relido", () => {
  describe("a pergunta do sistema da empresa (depois do funil)", () => {
    const ateOSistema = () => {
      estado.progresso = { org_id: "org-1", completed_steps: ["voce", "empresa", "publico", "ia"], current_step: "pipeline" };
      const onTerminar = vi.fn();
      render(<ConversaSetup parte="atendente" onTerminar={onTerminar} atraso={0} />);
      return onTerminar;
    };
    const guardado = () => JSON.parse(window.localStorage.getItem("via:ferramenta:org-1") ?? "null");

    it("resposta com nome: reage com o nome, guarda o convite pendente e termina, sem tocar em setup_progress", async () => {
      const onTerminar = ateOSistema();
      await responder("setup-sistema", "Sim, o Bling");
      await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
      expect(falas()).toContain("Anotado: Bling. Depois do tour, eu te guio para conectar. Leva uns 10 minutos.");
      expect(screen.queryByTestId("setup-sistema-nome")).not.toBeInTheDocument();
      expect(guardado()).toMatchObject({ usa: true, nome: "Bling", convite: "pendente" });
      expect(salvarEtapa.mock.calls.map((c) => c[0].step)).toEqual(["pipeline"]);
      expect(atualizarOrg).not.toHaveBeenCalled();
    });

    it("“sim” sem nome: pergunta o nome e só guarda a resposta inteira, com o nome", async () => {
      const onTerminar = ateOSistema();
      await responder("setup-sistema", "Sim");
      await screen.findByTestId("setup-sistema-nome");
      expect(falas().at(-1)).toBe("Qual é o nome dele?");
      // Nada guardado ainda: o "sim" sozinho não reabre convite nenhum.
      expect(guardado()).toBeNull();
      await responder("setup-sistema-nome", "Omie");
      await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
      expect(falas()).toContain("Anotado: Omie. Depois do tour, eu te guio para conectar. Leva uns 10 minutos.");
      expect(guardado()).toMatchObject({ usa: true, nome: "Omie", convite: "pendente" });
    });

    it("“sim” e depois “Fica para depois”: guarda que usa um sistema, sem nome", async () => {
      const onTerminar = ateOSistema();
      await responder("setup-sistema", "Sim");
      await screen.findByTestId("setup-sistema-nome");
      expect(guardado()).toBeNull();
      // Enviar vazio é o "Fica para depois" da pergunta opcional.
      await responder("setup-sistema-nome", "");
      await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
      expect(guardado()).toMatchObject({ usa: true, nome: null, convite: "pendente" });
    });

    it("“não”: combinado, e nenhum convite", async () => {
      const onTerminar = ateOSistema();
      await responder("setup-sistema", "não");
      await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
      expect(falas()).toContain("Combinado. Se um dia precisar, as integrações ficam em Configurações.");
      expect(guardado()).toMatchObject({ usa: false, convite: "dispensado" });
    });
  });

  describe("revisão final: o sistema de origem e o banco relido", () => {
    const linhaBling = {
      id: "00000000-0000-4000-8000-0000000000a1", org_id: "org-1", nome: "Bling", tipo: "erp", sistema: "bling", origem: "conversa", status: "conectada",
      webhook_endpoint_id: "ep-1", created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z",
    };
    const leiturasDaOrg = () => ferramentas.banco!.chamadas.filter((c) => c.op === "select" && Object.keys(c.filtros).join() === "org_id");

    it("achado 7: a conversa relê ferramentas_da_empresa ao abrir (a volta da conversa de conexão não deixa o banco velho)", async () => {
      // O onboarding leu antes da ida ao "Outros": nada ainda.
      await act(async () => { await relerFerramentas("org-1"); });
      // A conversa de conexão gravou fora do store.
      ferramentas.banco!.linhas.push(structuredClone(linhaBling));
      estado.progresso = { org_id: "org-1", completed_steps: ["dados", "voce", "empresa", "publico", "ia"], current_step: "pipeline" };
      const onTerminar = vi.fn();
      render(<ConversaSetup parte="atendente" onTerminar={onTerminar} atraso={0} />);
      await screen.findByTestId("setup-sistema");
      await waitFor(() => expect(falas().at(-1)).toMatch(/^Uma última pergunta: além do Bling, /));
      await responder("setup-sistema", "sim, o Bling");
      await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
      expect(falas()).toContain("A conexão com o Bling já está pronta.");
    });

    it("achado 7: relê uma vez só, também no StrictMode", async () => {
      await act(async () => { await relerFerramentas("org-1"); });
      const antes = leiturasDaOrg().length;
      render(<StrictMode><ConversaSetup parte="atendente" onTerminar={vi.fn()} atraso={0} /></StrictMode>);
      await waitFor(() => expect(leiturasDaOrg().length).toBe(antes + 1));
      await act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
      expect(leiturasDaOrg().length).toBe(antes + 1);
    });

    it("achado 10: responder o próprio CRM de origem diz que está pronto e não guarda nada", async () => {
      estado.crm = [{ provider: "pipedrive", status: "connected", last_sync_at: "2026-11-05T12:00:00.000Z", created_at: "2026-11-05T10:00:00.000Z" }];
      estado.progresso = { org_id: "org-1", completed_steps: ["dados", "funil:pipedrive", "voce", "empresa", "publico", "ia"], current_step: "pipeline" };
      const onTerminar = vi.fn();
      render(<ConversaSetup parte="atendente" onTerminar={onTerminar} atraso={0} />);
      await screen.findByTestId("setup-sistema");
      expect(falas().at(-1)).toBe("Uma última pergunta: além do Pipedrive, você usa algum sistema para cadastrar produtos ou pedidos? Por exemplo, Bling, Omie ou Tiny.");
      await responder("setup-sistema", "sim, o Pipedrive");
      await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
      expect(falas()).toContain("A conexão com o Pipedrive já está pronta.");
      expect(falas().join(" ")).not.toContain("Anotado");
      expect(window.localStorage.getItem("via:ferramenta:org-1")).toBeNull();
      await act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
      expect(ferramentas.banco!.linhas).toHaveLength(0);
      expect(ferramentas.banco!.chamadas.some((c) => c.op === "insert" || c.op === "update")).toBe(false);
    });

    describe("achado 6: sistemaDeOrigemDe", () => {
      const crm = (provider: string, status: string, last_sync_at: string | null, created_at: string) =>
        ({ provider, status, last_sync_at, created_at }) as unknown as CrmConnection;

      it("a conexão de CRM com erro (a importação falhou) não conta", () => {
        expect(sistemaDeOrigemDe([], [crm("hubspot", "error", "2026-11-07T10:00:00.000Z", "2026-11-07T09:00:00.000Z")])).toBeNull();
        expect(sistemaDeOrigemDe([], [
          crm("pipedrive", "connected", null, "2026-11-01T10:00:00.000Z"),
          crm("hubspot", "error", "2026-11-07T10:00:00.000Z", "2026-11-07T09:00:00.000Z"),
        ])).toBe("Pipedrive");
      });

      it("entre as conectadas, vence a de sincronização mais recente; sem nenhuma sincronizada, a mais recente", () => {
        expect(sistemaDeOrigemDe([], [
          crm("hubspot", "connected", "2026-11-08T10:00:00.000Z", "2026-11-01T10:00:00.000Z"),
          crm("pipedrive", "connected", "2026-11-06T10:00:00.000Z", "2026-11-05T10:00:00.000Z"),
          crm("agendor", "connected", null, "2026-11-07T10:00:00.000Z"),
        ])).toBe("HubSpot");
        expect(sistemaDeOrigemDe([], [
          crm("hubspot", "connected", null, "2026-11-01T10:00:00.000Z"),
          crm("pipedrive", "connected", null, "2026-11-05T10:00:00.000Z"),
        ])).toBe("Pipedrive");
        expect(sistemaDeOrigemDe([], undefined)).toBeNull();
      });

      it("o sistema conectado de ferramentas_da_empresa vem antes do CRM", () => {
        const linha = { ...linhaBling } as unknown as LinhaFerramenta;
        expect(sistemaDeOrigemDe([linha], [crm("hubspot", "connected", "2026-11-08T10:00:00.000Z", "2026-11-01T10:00:00.000Z")])).toBe("Bling");
      });
    });
  });
});

describe("ConversaSetup, revisão (o “Voltar” da barra)", () => {
  it("o negócio fechado não pula para a frente: abre dizendo o que vai rever e pergunta de novo", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO], current_step: "ia" };
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="negocio" revisao onTerminar={onTerminar} atraso={0} />);

    await screen.findByTestId("stub-negocio");
    expect(falas()[0]).toBe("Claro, Ana. Vamos rever o seu negócio.");
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Revisão");
    expect(onTerminar).not.toHaveBeenCalled();

    await responder("stub-negocio", "Somos a Clínica Sorriso.");
    // Sem a passagem para o CRM: da revisão, o onboarding volta para onde a pessoa estava.
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1));
    expect(falas()).not.toContain(PASSAGEM);
    expect(screen.getByTestId("conversa-contador")).toHaveTextContent("Revisão feita");
    // As etapas já concluídas não são gravadas de novo.
    expect(salvarEtapa).not.toHaveBeenCalled();
    expect(pularEtapa).not.toHaveBeenCalled();
  });

  it("na atendente revista, “deixar para depois” não marca como pulada a etapa que estava concluída", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO, "modelo", "pipeline", "dados", "ia"], current_step: "canal" };
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="atendente" revisao onTerminar={onTerminar} atraso={0} />);
    await screen.findByTestId("stub-atendente");
    expect(falas()[0]).toBe("Claro, Ana. Vamos rever a sua atendente.");
    await responder("stub-atendente", "Pular");
    // A pergunta do sistema volta, e Enter mantém a resposta de antes.
    await responder("setup-sistema", "");
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1));
    expect(pularEtapa).not.toHaveBeenCalled();
    expect(salvarEtapa).not.toHaveBeenCalled();
    expect(falas().at(-1)).toBe("Pronto. Agora voltamos ao canal.");
    // Enter na pergunta do sistema mantém a resposta: o balão diz isso.
    expect(respostas()).toContain("Fica como está");
    expect(respostas()).not.toContain("Deixar para depois");
    // O cabeçalho não promete o canal nem o CRM: da revisão, volta para onde a pessoa estava.
    expect(screen.getByTestId("conversa-chat")).toHaveTextContent("pronta para seguir");
  });

  it("na revisão, pular o nome do sistema mostra “Fica para depois”: a resposta muda, não fica como está", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO, "modelo", "pipeline", "dados", "ia"], current_step: "canal" };
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="atendente" revisao onTerminar={onTerminar} atraso={0} />);
    await responder("stub-atendente", "Pular");
    await responder("setup-sistema", "Sim");
    await screen.findByTestId("setup-sistema-nome");
    await responder("setup-sistema-nome", "");
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1), { timeout: 2000 });
    // Pular o nome grava "usa um sistema, sem nome".
    expect(JSON.parse(window.localStorage.getItem("via:ferramenta:org-1") ?? "null")).toMatchObject({ usa: true, nome: null });
    expect(respostas()).toContain("Fica para depois");
    expect(respostas()).not.toContain("Fica como está");
  });

  it("sem o nome no cadastro, a revisão pergunta o nome, grava a resposta e não regrava a etapa concluída", async () => {
    estado.perfil = { full_name: null, phone: null };
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO], current_step: "ia" };
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="negocio" revisao onTerminar={onTerminar} atraso={0} />);

    await responder("setup-voce-nome", "Ana Souza");
    await responder("stub-negocio", "Somos a Clínica Sorriso.");
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1));
    expect(atualizarPerfil).toHaveBeenCalledWith(expect.objectContaining({ full_name: "Ana Souza" }));
    expect(salvarEtapa).not.toHaveBeenCalled();
  });

  it("sem revisão, o mesmo negócio fechado só passa adiante (é a reabertura de sempre)", async () => {
    estado.progresso = { org_id: "org-1", completed_steps: [...NEGOCIO], current_step: "ia" };
    const onTerminar = vi.fn();
    render(<ConversaSetup parte="negocio" onTerminar={onTerminar} atraso={0} />);
    await waitFor(() => expect(onTerminar).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("stub-negocio")).not.toBeInTheDocument();
  });
});
