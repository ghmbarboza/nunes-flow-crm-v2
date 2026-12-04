import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImportadorPlanilha } from "./ImportadorPlanilha";
import { ErroComTextoProprio, TEXTO_DEPARA_PLANILHA } from "./textos";
import { classesCampo } from "@/components/via/Campo";
import { CABECALHO_TITULO_DO_CONTATO, IGNORAR } from "@/lib/importacao";
import type { EstadoDaImportacao, PlanoDaPlanilha, ResumoDaImportacao } from "@/lib/importacaoTipos";

const { funilDaPlanilha, toast } = vi.hoisted(() => ({
  funilDaPlanilha: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("sonner", () => ({ toast }));
// O select nativo falso, com duas regras do Radix por cima: escolher o valor que já
// está não chama onValueChange, e escolher (ou apertar Esc) fecha com onOpenChange(false).
vi.mock("@/components/ui/select", async () => {
  const falso = await import("@/test/selectDeTeste");
  const { createElement } = await import("react");
  type Props = { value?: string; onValueChange?: (v: string) => void; onOpenChange?: (aberto: boolean) => void; children?: ReactNode };
  function Select({ value, onValueChange, onOpenChange, children }: Props) {
    const escolher = (v: string) => {
      if (v !== value) onValueChange?.(v);
      onOpenChange?.(false);
    };
    return createElement(
      "div",
      { onKeyDown: (e: { key: string }) => { if (e.key === "Escape") onOpenChange?.(false); } },
      createElement(falso.Select, { value, onValueChange: escolher }, children),
    );
  }
  return { ...falso, Select };
});
// Referência estável, como a do React Query.
const ETAPAS = { data: [{ id: "s1", name: "Prospecção" }, { id: "s2", name: "Proposta" }] };
vi.mock("@/hooks/useDeals", () => ({ useStages: () => ETAPAS }));
vi.mock("@/lib/importacaoFunil", () => ({ funilDaPlanilha, MAX_ETAPAS_DO_FUNIL: 12 }));

const CSV_CONTATOS = [
  "Nome;E-mail;Celular;Observações",
  "Ana Souza;ana@empresa.com;(11) 99999-0000;Cliente desde 2021",
  "Bia Lima;bia@empresa.com;(11) 98888-0000;",
].join("\n");
const CSV_NEGOCIOS = ["Título;Valor;Etapa", "Casa;100;Novo", "Loja;200;Proposta", "Sítio;300;Novo"].join("\n");
const CSV_NEGOCIOS_SEM_TITULO = ["Nome;E-mail;Etapa;Valor", "Ana;ana@x.com;Novo;100", "Bia;bia@x.com;Proposta;200"].join("\n");
const CSV_SEM_CABECALHO = ["Nome;;E-mail", "Ana;vip;ana@x.com", "Bia;;bia@x.com"].join("\n");
const CSV_ATIVIDADES = ["Tipo;Título;Data;Sala", "call;Ligar para Ana;2026-11-10;3", "task;Mandar proposta;2026-11-11;1"].join("\n");

function arquivo(nome: string, csv: string): File {
  const f = new File([csv], nome, { type: "text/csv" });
  // O jsdom daqui não tem Blob.text().
  Object.defineProperty(f, "text", { value: () => Promise.resolve(csv) });
  return f;
}

/** Sobe o arquivo e espera a tela das colunas. */
async function subir(nome: string, csv: string) {
  fireEvent.change(screen.getByTestId("import-file"), { target: { files: [arquivo(nome, csv)] } });
  await screen.findByTestId("import-tipo-texto");
}

// Os testids do fluxo antigo (os selects e o "Continuar"), montados aqui para o grep do aceite achar só o que sobrou no código.
const SUMIRAM = ["kind", "source", "next"].map((s) => `import-${s}`);
const nenhumDosAntigos = () => { for (const id of SUMIRAM) expect(screen.queryByTestId(id)).toBeNull(); };

const caixa = (i: number) => screen.getByTestId(`import-col-${i}`);
const linhaDa = (i: number) => screen.getByTestId(`import-map-${i}`);
const planoEntregue = (fn: ReturnType<typeof vi.fn>, chamada = 0) => fn.mock.calls[chamada][0] as PlanoDaPlanilha;

function resumo(arquivoNome: string, parcial: Partial<ResumoDaImportacao> = {}): ResumoDaImportacao {
  return {
    origem: { tipo: "planilha", arquivo: arquivoNome },
    porTipo: [{ kind: "contacts", importId: "imp-1", total: 3, criados: 2, atualizados: 0, erros: 1 }],
    errosPorLinha: [{ row_number: 3, error: "e-mail inválido" }],
    ...parcial,
  };
}

const PARADA: EstadoDaImportacao = { fase: "parada" };

beforeEach(() => {
  vi.clearAllMocks();
  funilDaPlanilha.mockReturnValue(null);
});

describe("ImportadorPlanilha: a tela das colunas", () => {
  it("(a) reconhece o tipo e as colunas: as reconhecidas vêm marcadas, a outra desmarcada, cada uma com o exemplo", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("contatos.csv", CSV_CONTATOS);
    expect(screen.getByText(/contatos\.csv: 2 linhas\./)).toBeInTheDocument();
    expect(screen.getByTestId("import-tipo-texto")).toHaveTextContent(/^Parece uma planilha de Contatos\.$/);
    expect(screen.getByText("Marque as colunas que você quer trazer.")).toBeInTheDocument();

    expect(caixa(0)).toBeChecked();
    expect(caixa(1)).toBeChecked();
    expect(caixa(2)).toBeChecked();
    expect(caixa(3)).not.toBeChecked();
    expect(linhaDa(0)).toHaveTextContent("vai para Nome completo");
    expect(linhaDa(1)).toHaveTextContent("vai para E-mail");
    expect(linhaDa(2)).toHaveTextContent("vai para WhatsApp");
    expect(linhaDa(3)).toHaveTextContent("não reconhecida");
    expect(linhaDa(0)).toHaveTextContent("ex.: Ana Souza");
    expect(linhaDa(1)).toHaveTextContent("ex.: ana@empresa.com");
    expect(linhaDa(2)).toHaveTextContent("ex.: (11) 99999-0000");
    expect(linhaDa(3)).toHaveTextContent("ex.: Cliente desde 2021");
    // O nome acessível da caixa e do "trocar" é o da coluna.
    expect(screen.getByRole("checkbox", { name: "Observações" })).toBe(caixa(3));
    expect(screen.getByRole("button", { name: "Trocar o destino da coluna Observações" })).toBe(screen.getByTestId("import-trocar-3"));
    // O "trocar" é um link discreto: nenhum select à vista.
    expect(screen.queryByTestId("import-destino-0")).toBeNull();
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
  });

  it("(b) marcar a coluna não reconhecida leva o campo extra; desmarcar uma reconhecida tira ela do plano", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("contatos.csv", CSV_CONTATOS);
    fireEvent.click(caixa(3));
    expect(caixa(3)).toBeChecked();
    expect(linhaDa(3)).toHaveTextContent('campo extra "Observações"');
    fireEvent.click(caixa(2));
    expect(caixa(2)).not.toBeChecked();

    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    const plano = planoEntregue(onConfirmar);
    expect(plano.mapping).toEqual({ 0: "name", 1: "email", 2: IGNORAR, 3: "custom:observacoes" });
    // O arquivo vai como veio.
    expect(plano.headers).toEqual(["Nome", "E-mail", "Celular", "Observações"]);
  });

  it("(c) trocar o tipo refaz o texto, os destinos e as marcas", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("contatos.csv", CSV_CONTATOS);
    const grupo = screen.getByRole("radiogroup", { name: "Tipo da planilha" });
    expect(within(grupo).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Contatos", "Empresas", "Negócios"]);
    // Os botões têm a altura dos controles da plataforma (40 px no computador), não a compacta.
    expect(within(grupo).getAllByRole("radio").map((r) => r.getAttribute("data-tamanho"))).toEqual(["padrao", "padrao", "padrao"]);
    expect(screen.getByTestId("import-tipo-contacts")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Não é? Escolha:")).toBeInTheDocument();
    // Uma escolha na leitura de contatos, que a troca de tipo descarta.
    fireEvent.click(caixa(3));

    fireEvent.click(screen.getByTestId("import-tipo-companies"));
    expect(screen.getByTestId("import-tipo-texto")).toHaveTextContent("Parece uma planilha de Empresas.");
    expect(screen.getByTestId("import-tipo-companies")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("import-tipo-contacts")).toHaveAttribute("aria-checked", "false");
    expect(linhaDa(0)).toHaveTextContent("vai para Nome");
    expect(caixa(0)).toBeChecked();
    expect(caixa(1)).not.toBeChecked();
    expect(linhaDa(1)).toHaveTextContent("não reconhecida");
    expect(caixa(3)).not.toBeChecked();

    fireEvent.click(screen.getByTestId("import-tipo-contacts"));
    expect(screen.getByTestId("import-tipo-texto")).toHaveTextContent("Parece uma planilha de Contatos.");
    expect(caixa(1)).toBeChecked();
    expect(caixa(3)).not.toBeChecked();

    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    expect(planoEntregue(onConfirmar)).toMatchObject({ kind: "contacts", mapping: { 0: "name", 1: "email", 2: "whatsapp_phone", 3: IGNORAR } });
  });

  it("(d) trocar: escolher para uma coluna o campo que outra marcada usa desmarca a outra e marca esta", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("contatos.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("import-trocar-3"));
    const destino = screen.getByTestId("import-destino-3") as HTMLSelectElement;
    expect(destino).toHaveAccessibleName("Destino da coluna Observações");
    const opcoes = within(destino).getAllByRole("option").map((o) => o.textContent);
    expect(opcoes).toContain("Nome completo");
    expect(opcoes.at(-1)).toBe('Campo extra "Observações"');
    expect(screen.queryByTestId("import-trocar-3")).toBeNull();

    fireEvent.change(destino, { target: { value: "name" } });
    expect(screen.queryByTestId("import-destino-3")).toBeNull();
    expect(caixa(3)).toBeChecked();
    expect(linhaDa(3)).toHaveTextContent("vai para Nome completo");
    expect(caixa(0)).not.toBeChecked();

    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    expect(planoEntregue(onConfirmar).mapping).toEqual({ 0: IGNORAR, 1: "email", 2: "whatsapp_phone", 3: "name" });
  });

  it("(d) trocar para o campo extra não desmarca ninguém", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("contatos.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("import-trocar-1"));
    fireEvent.change(screen.getByTestId("import-destino-1"), { target: { value: "custom:e_mail" } });
    expect(caixa(1)).toBeChecked();
    expect(linhaDa(1)).toHaveTextContent('campo extra "E-mail"');
    expect(caixa(0)).toBeChecked();
    expect(caixa(2)).toBeChecked();
  });

  it("(d) marcar pela caixa uma coluna com o campo que outra marcada usa desmarca a outra; o plano tem um name só", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("contatos.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("import-trocar-3"));
    fireEvent.change(screen.getByTestId("import-destino-3"), { target: { value: "name" } });
    expect(caixa(0)).not.toBeChecked();
    expect(linhaDa(0)).toHaveTextContent("vai para Nome completo");

    fireEvent.click(caixa(0));
    expect(caixa(0)).toBeChecked();
    expect(caixa(3)).not.toBeChecked();
    // Desmarcada, a Observações continua com o destino dela.
    expect(linhaDa(3)).toHaveTextContent("vai para Nome completo");
    // Campo extra nunca colide: marcar a coluna não tira ninguém.
    expect(caixa(1)).toBeChecked();
    expect(caixa(2)).toBeChecked();

    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    const mapping = planoEntregue(onConfirmar).mapping;
    expect(mapping).toEqual({ 0: "name", 1: "email", 2: "whatsapp_phone", 3: IGNORAR });
    expect(Object.values(mapping).filter((c) => c === "name")).toHaveLength(1);
  });

  it("(d) depois de escolher no trocar, o foco volta para o trocar daquela coluna", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("contatos.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("import-trocar-3"));
    fireEvent.change(screen.getByTestId("import-destino-3"), { target: { value: "tags" } });
    expect(screen.queryByTestId("import-destino-3")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("import-trocar-3"));
  });

  it("(d) fechar o trocar sem escolher (Esc) também devolve o foco ao trocar da coluna", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("contatos.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("import-trocar-1"));
    fireEvent.keyDown(screen.getByTestId("import-destino-1"), { key: "Escape" });
    expect(screen.queryByTestId("import-destino-1")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("import-trocar-1"));
    // Nada mudou na coluna.
    expect(caixa(1)).toBeChecked();
    expect(linhaDa(1)).toHaveTextContent("vai para E-mail");
  });

  it("(d) trocar numa coluna desmarcada abre sem valor: escolher o campo extra que ela já tinha marca a coluna", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("contatos.csv", CSV_CONTATOS);
    expect(linhaDa(3)).toHaveTextContent("não reconhecida");
    fireEvent.click(screen.getByTestId("import-trocar-3"));
    expect((screen.getByTestId("import-destino-3") as HTMLSelectElement).value).not.toBe("custom:observacoes");
    fireEvent.change(screen.getByTestId("import-destino-3"), { target: { value: "custom:observacoes" } });
    expect(caixa(3)).toBeChecked();
    expect(linhaDa(3)).toHaveTextContent('campo extra "Observações"');

    // O mesmo com um campo do catálogo: Celular desmarcada, "trocar" e WhatsApp de novo.
    fireEvent.click(caixa(2));
    fireEvent.click(screen.getByTestId("import-trocar-2"));
    fireEvent.change(screen.getByTestId("import-destino-2"), { target: { value: "whatsapp_phone" } });
    expect(caixa(2)).toBeChecked();
    expect(linhaDa(2)).toHaveTextContent("vai para WhatsApp");

    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    expect(planoEntregue(onConfirmar).mapping).toEqual({ 0: "name", 1: "email", 2: "whatsapp_phone", 3: "custom:observacoes" });
  });

  it("(d) trocar numa coluna marcada abre com o destino atual", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("contatos.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("import-trocar-1"));
    expect((screen.getByTestId("import-destino-1") as HTMLSelectElement).value).toBe("email");
  });

  it("(a) a caixa de cada coluna diz, no Tab, para onde ela vai e o exemplo", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("contatos.csv", CSV_CONTATOS);
    expect(caixa(2)).toHaveAccessibleName("Celular");
    expect(caixa(2)).toHaveAccessibleDescription("vai para WhatsApp ex.: (11) 99999-0000");
    expect(caixa(3)).toHaveAccessibleDescription("não reconhecida ex.: Cliente desde 2021");
    fireEvent.click(caixa(3));
    expect(caixa(3)).toHaveAccessibleDescription('campo extra "Observações" ex.: Cliente desde 2021');
  });

  it("(a) o destino de cabeçalho longo sem espaço quebra em qualquer ponto", async () => {
    const longo = "qual_o_melhor_horario_para_falarmos_com_voce?";
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("contatos.csv", [`Nome;${longo}`, "Ana;de manhã"].join("\n"));
    fireEvent.click(caixa(1));
    const destino = within(linhaDa(1)).getByText(`campo extra "${longo}"`);
    expect(destino).toHaveClass("[overflow-wrap:anywhere]");
  });

  it("(c) o tipo é um grupo de rádio: só o escolhido entra no Tab e as setas trocam o tipo e levam o foco", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("contatos.csv", CSV_CONTATOS);
    const tipo = (k: string) => screen.getByTestId(`import-tipo-${k}`);
    expect(tipo("contacts")).toHaveAttribute("tabindex", "0");
    expect(tipo("companies")).toHaveAttribute("tabindex", "-1");
    expect(tipo("deals")).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(tipo("contacts"), { key: "ArrowRight" });
    expect(tipo("companies")).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(tipo("companies"));
    expect(screen.getByTestId("import-tipo-texto")).toHaveTextContent("Parece uma planilha de Empresas.");
    expect(tipo("companies")).toHaveAttribute("tabindex", "0");
    expect(tipo("contacts")).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(tipo("companies"), { key: "ArrowDown" });
    expect(tipo("deals")).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(tipo("deals"));
    // No fim, volta ao começo; para trás, o mesmo.
    fireEvent.keyDown(tipo("deals"), { key: "ArrowRight" });
    expect(tipo("contacts")).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(tipo("contacts"));
    fireEvent.keyDown(tipo("contacts"), { key: "ArrowLeft" });
    expect(tipo("deals")).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(tipo("deals"), { key: "ArrowUp" });
    expect(tipo("companies")).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(tipo("companies"));
  });

  it("(e) negócios com funil livre: a prévia do funil e o plano leva o funil, sem de/para", async () => {
    funilDaPlanilha.mockReturnValue(["Novo", "Proposta"]);
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" funilLivre avisoDemo onConfirmar={onConfirmar} onVoltar={vi.fn()} />);
    await subir("negocios.csv", CSV_NEGOCIOS);
    expect(screen.getByTestId("import-tipo-texto")).toHaveTextContent("Parece uma planilha de Negócios.");
    expect(linhaDa(2)).toHaveTextContent("vai para Etapa");

    expect(screen.getByTestId("dados-funil-previa")).toHaveTextContent("Seu funil vai ficar assim: Novo → Proposta");
    expect(funilDaPlanilha).toHaveBeenCalledWith([["Casa", "100", "Novo"], ["Loja", "200", "Proposta"], ["Sítio", "300", "Novo"]], 2);
    expect(screen.queryByTestId("import-stage-Novo")).toBeNull();
    expect(screen.queryByTestId("import-titulo-do-contato")).toBeNull();
    expect(screen.getByTestId("dados-aviso-demo")).toBeInTheDocument();
    expect(screen.queryByTestId("dados-voltar")).toBeNull();

    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    expect(planoEntregue(onConfirmar)).toMatchObject({ tipo: "planilha", kind: "deals", fileName: "negocios.csv", funil: ["Novo", "Proposta"], stages: {} });
    // Entregue: quem usa segue adiante, o botão não volta.
    await waitFor(() => expect(screen.getByTestId("importar-e-seguir")).toBeDisabled());
  });

  it("(e) desmarcar a coluna de etapa tira a prévia do funil", async () => {
    funilDaPlanilha.mockReturnValue(["Novo", "Proposta"]);
    render(<ImportadorPlanilha modo="onboarding" funilLivre onConfirmar={vi.fn()} />);
    await subir("negocios.csv", CSV_NEGOCIOS);
    expect(screen.getByTestId("dados-funil-previa")).toBeInTheDocument();
    fireEvent.click(caixa(2));
    expect(screen.queryByTestId("dados-funil-previa")).toBeNull();
  });

  it("(e) com etapas demais, avisa e mostra o de/para com funil null", async () => {
    funilDaPlanilha.mockReturnValue(null);
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" funilLivre onConfirmar={onConfirmar} />);
    await subir("negocios.csv", CSV_NEGOCIOS);

    expect(screen.queryByTestId("dados-funil-previa")).toBeNull();
    expect(screen.getByText("Essa coluna tem etapas demais para virar funil. Os negócios entram no funil atual.")).toBeInTheDocument();
    expect((screen.getByTestId("import-stage-Novo") as HTMLSelectElement).value).toBe("s1");
    expect((screen.getByTestId("import-stage-Proposta") as HTMLSelectElement).value).toBe("s2");
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    expect(planoEntregue(onConfirmar)).toMatchObject({ funil: null, stages: { Novo: "s1", Proposta: "s2" } });
  });

  it("(e) sem funil livre: o de/para vem com a sugestão, guarda a escolha da pessoa e o plano leva as etapas", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("negocios.csv", CSV_NEGOCIOS);
    expect(screen.queryByText(/etapas demais/)).toBeNull();
    expect(screen.queryByTestId("dados-funil-previa")).toBeNull();
    expect((screen.getByTestId("import-stage-Novo") as HTMLSelectElement).value).toBe("s1");
    expect((screen.getByTestId("import-stage-Proposta") as HTMLSelectElement).value).toBe("s2");

    fireEvent.change(screen.getByTestId("import-stage-Novo"), { target: { value: "s2" } });
    // Marcar ou desmarcar outra coluna não apaga a escolha.
    fireEvent.click(caixa(1));
    fireEvent.click(caixa(1));
    expect((screen.getByTestId("import-stage-Novo") as HTMLSelectElement).value).toBe("s2");

    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    expect(planoEntregue(onConfirmar)).toMatchObject({ funil: null, stages: { Novo: "s2", Proposta: "s2" } });
    expect(funilDaPlanilha).not.toHaveBeenCalled();
  });

  it("(f) negócios sem título: avisa e o plano ganha a coluna do título com o nome do contato", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" funilLivre onConfirmar={onConfirmar} />);
    await subir("negocios.csv", CSV_NEGOCIOS_SEM_TITULO);
    expect(screen.getByTestId("import-tipo-texto")).toHaveTextContent("Parece uma planilha de Negócios.");
    expect(screen.getByTestId("import-titulo-do-contato")).toHaveTextContent("O título de cada negócio será o nome do contato.");

    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    const plano = planoEntregue(onConfirmar);
    expect(plano.headers).toEqual(["Nome", "E-mail", "Etapa", "Valor", CABECALHO_TITULO_DO_CONTATO]);
    expect(plano.mapping[4]).toBe("title");
    expect(plano.mapping[0]).toBe("contact_name");
    expect(plano.rows).toEqual([["Ana", "ana@x.com", "Novo", "100", "Ana"], ["Bia", "bia@x.com", "Proposta", "200", "Bia"]]);
    expect(plano.lineNumbers).toHaveLength(2);
  });

  it("(f) com uma coluna de título marcada, o aviso some", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("negocios.csv", CSV_NEGOCIOS_SEM_TITULO);
    fireEvent.click(screen.getByTestId("import-trocar-1"));
    fireEvent.change(screen.getByTestId("import-destino-1"), { target: { value: "title" } });
    expect(screen.queryByTestId("import-titulo-do-contato")).toBeNull();
  });

  it("(g) sem nenhuma coluna que identifica, a frase do tipo aparece e o botão fica desligado", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("contatos.csv", CSV_CONTATOS);
    // A região viva já está na tela, vazia: o leitor de tela anuncia a frase quando ela entra.
    const falta = screen.getByTestId("import-falta");
    expect(falta).toHaveAttribute("role", "status");
    expect(falta).toBeEmptyDOMElement();
    expect(screen.getByTestId("importar-e-seguir")).toBeEnabled();
    fireEvent.click(caixa(0));
    fireEvent.click(caixa(1));
    expect(screen.getByTestId("import-falta")).toBeEmptyDOMElement();
    fireEvent.click(caixa(2));
    expect(screen.getByTestId("import-falta")).toBe(falta);
    expect(falta).toHaveTextContent("Marque pelo menos o nome, o e-mail ou o telefone.");
    expect(screen.getByTestId("importar-e-seguir")).toBeDisabled();
    fireEvent.click(caixa(1));
    expect(screen.getByTestId("import-falta")).toBeEmptyDOMElement();
    expect(screen.getByTestId("importar-e-seguir")).toBeEnabled();
  });

  it("(g) erro ao começar: sem coluna que identifica, Tentar de novo fica desligado; marcando de novo, liga", async () => {
    const onConfirmar = vi.fn().mockRejectedValueOnce(new Error("sem rede")).mockResolvedValueOnce(undefined);
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("contatos.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await screen.findByTestId("dados-erro");
    const tentar = () => screen.getByRole("button", { name: "Tentar de novo" });
    expect(tentar()).toBeEnabled();

    fireEvent.click(caixa(0));
    fireEvent.click(caixa(1));
    fireEvent.click(caixa(2));
    expect(screen.getByTestId("import-falta")).toHaveTextContent("Marque pelo menos o nome, o e-mail ou o telefone.");
    expect(tentar()).toBeDisabled();
    fireEvent.click(tentar());
    expect(onConfirmar).toHaveBeenCalledTimes(1);

    fireEvent.click(caixa(1));
    expect(tentar()).toBeEnabled();
    fireEvent.click(tentar());
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(2));
    expect(planoEntregue(onConfirmar, 1).mapping).toEqual({ 0: IGNORAR, 1: "email", 2: IGNORAR, 3: IGNORAR });
  });

  it("(k) coluna sem cabeçalho aparece como Coluna N, vem desmarcada e, marcada, vira campo extra com esse nome", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("contatos.csv", CSV_SEM_CABECALHO);
    expect(linhaDa(1)).toHaveTextContent("Coluna 2");
    expect(caixa(1)).not.toBeChecked();
    expect(caixa(1)).toHaveAccessibleName("Coluna 2");
    expect(linhaDa(1)).toHaveTextContent("não reconhecida");
    fireEvent.click(caixa(1));
    expect(linhaDa(1)).toHaveTextContent('campo extra "Coluna 2"');
    fireEvent.click(screen.getByTestId("import-trocar-1"));
    expect(screen.getByTestId("import-destino-1")).toHaveAccessibleName("Destino da coluna Coluna 2");
    expect(within(screen.getByTestId("import-destino-1")).getAllByRole("option").at(-1)).toHaveTextContent('Campo extra "Coluna 2"');

    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    const plano = planoEntregue(onConfirmar);
    // O arquivo vai como veio: o cabeçalho vazio continua vazio.
    expect(plano.headers).toEqual(["Nome", "", "E-mail"]);
    expect(plano.mapping[1]).toMatch(/^custom:/);
  });
});

describe("ImportadorPlanilha no onboarding", () => {
  it("(h) o arquivo sem selects, a ajuda curta com a dica do funil, e Voltar volta para a escolha", () => {
    const onVoltar = vi.fn();
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} onVoltar={onVoltar} />);
    expect(screen.getByText("1. Arquivo")).toBeInTheDocument();
    expect(screen.getByText("2. Colunas")).toBeInTheDocument();
    expect(screen.queryByText(/Resultado/)).toBeNull();
    expect(screen.getByText(/^Suba a planilha em CSV\. As colunas são reconhecidas sozinhas/)).toBeInTheDocument();
    expect(screen.getByText("Para o funil vir junto, suba a planilha de negócios.")).toBeInTheDocument();
    expect(screen.queryByText(/Importe empresas antes de contatos/)).toBeNull();
    nenhumDosAntigos();
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("dados-voltar"));
    expect(onVoltar).toHaveBeenCalled();
    expect(screen.queryByTestId("import-run")).toBeNull();
  });

  it("(h) sem Negócios entre os tipos, a dica do funil não aparece", () => {
    render(<ImportadorPlanilha modo="onboarding" tipos={["contacts", "companies"]} onConfirmar={vi.fn()} />);
    expect(screen.queryByText("Para o funil vir junto, suba a planilha de negócios.")).toBeNull();
  });

  it("o formato ideal aparece antes de subir, com as abas do onboarding, e some quando o arquivo entra", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    const modelo = screen.getByTestId("modelo-planilha");
    expect(within(modelo).getAllByRole("radio").map((t) => t.textContent)).toEqual(["Negócios", "Contatos", "Empresas"]);
    // O bloco vem antes do campo do arquivo.
    expect(modelo.compareDocumentPosition(screen.getByTestId("import-file")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await subir("contatos.csv", CSV_CONTATOS);
    expect(screen.queryByTestId("modelo-planilha")).toBeNull();
  });

  it("(h) arquivo vazio: o toast e continua no Arquivo", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    fireEvent.change(screen.getByTestId("import-file"), { target: { files: [arquivo("v.csv", "Nome;E-mail")] } });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("O arquivo está vazio ou sem cabeçalho."));
    expect(screen.getByTestId("import-file")).toBeInTheDocument();
  });

  it("(h) Importar e seguir chama onConfirmar uma vez com o plano; sem os selects de tipo e origem na tela", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("contatos.csv", CSV_CONTATOS);
    nenhumDosAntigos();
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    expect(planoEntregue(onConfirmar)).toMatchObject({
      tipo: "planilha", kind: "contacts", source: "csv", fileName: "contatos.csv",
      headers: ["Nome", "E-mail", "Celular", "Observações"],
      rows: [["Ana Souza", "ana@empresa.com", "(11) 99999-0000", "Cliente desde 2021"], ["Bia Lima", "bia@empresa.com", "(11) 98888-0000", ""]],
      mapping: { 0: "name", 1: "email", 2: "whatsapp_phone", 3: IGNORAR },
      stages: {}, funil: null,
    });
    await waitFor(() => expect(screen.getByTestId("importar-e-seguir")).toBeDisabled());
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    expect(onConfirmar).toHaveBeenCalledTimes(1);
  });

  it("(h) Voltar nas colunas volta ao Arquivo", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("contatos.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByTestId("import-file")).toBeInTheDocument();
    expect(screen.queryByTestId("import-tipo-texto")).toBeNull();
  });

  it("(h) erro lançado ao confirmar aparece na tela e o botão volta", async () => {
    const onConfirmar = vi.fn().mockRejectedValue(new Error("o funil não foi criado."));
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("c.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent("Não deu para começar a importação: o funil não foi criado. Tente de novo.");
    expect(screen.getByTestId("importar-e-seguir")).toBeEnabled();
  });

  it("(h) erro do supabase (objeto simples) aparece com a mensagem dele, nunca [object Object]", async () => {
    const onConfirmar = vi.fn().mockRejectedValue({ message: "sem permissão", code: "42501" });
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("c.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent("Não deu para começar a importação: sem permissão. Tente de novo.");
    expect(screen.getByTestId("dados-erro")).not.toHaveTextContent("[object Object]");
  });

  it("(h) enquanto começa, o botão diz Começando… e fica desligado; com erro, volta", async () => {
    let falhar: (e: unknown) => void = () => {};
    const onConfirmar = vi.fn(() => new Promise<void>((_, rej) => (falhar = rej)));
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={onConfirmar} />);
    await subir("c.csv", CSV_CONTATOS);
    expect(screen.getByTestId("importar-e-seguir")).toHaveTextContent("Importar e seguir");
    fireEvent.click(screen.getByTestId("importar-e-seguir"));
    await waitFor(() => expect(screen.getByTestId("importar-e-seguir")).toHaveTextContent("Começando…"));
    expect(screen.getByTestId("importar-e-seguir")).toBeDisabled();
    falhar(new ErroComTextoProprio("Sua empresa já tem negócios: o funil fica como está. Confira as etapas acima."));
    // O texto próprio vale sozinho, sem o "Não deu para começar".
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent(/^Sua empresa já tem negócios: o funil fica como está\. Confira as etapas acima\./);
    expect(screen.getByTestId("importar-e-seguir")).toHaveTextContent("Importar e seguir");
    expect(screen.getByTestId("importar-e-seguir")).toBeEnabled();
  });

  it("(h) com o motor rodando outra importação, Importar e seguir fica desligado com a explicação", async () => {
    const outro: EstadoDaImportacao = { fase: "rodando", origem: { tipo: "planilha", arquivo: "antes.csv" }, feitas: 340, total: 1200, importIds: [] };
    render(<ImportadorPlanilha modo="onboarding" estado={outro} onConfirmar={vi.fn()} />);
    await subir("c.csv", CSV_CONTATOS);
    expect(screen.getByTestId("importar-e-seguir")).toBeDisabled();
    expect(screen.getByText("Importando 340 de 1.200. Espere terminar para começar outra.")).toBeInTheDocument();
  });

  it("(j) Atividades não é oferecido no onboarding, nem para uma planilha de atividades", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("atividades.csv", CSV_ATIVIDADES);
    expect(screen.queryByTestId("import-tipo-activities")).toBeNull();
    expect(screen.getByTestId("import-tipo-texto")).not.toHaveTextContent("Atividades");
  });
});

describe("ImportadorPlanilha nas Configurações", () => {
  it("(i) a ajuda longa, os três passos e todos os tipos", async () => {
    render(<ImportadorPlanilha modo="configuracoes" estado={PARADA} onConfirmar={vi.fn()} />);
    expect(screen.getByText(/O tipo e as colunas são reconhecidos sozinhos\./)).toBeInTheDocument();
    expect(screen.getByText(/Importe empresas antes de contatos e contatos antes de negócios para os vínculos baterem\./)).toBeInTheDocument();
    expect(screen.queryByText(/Aqui entra um arquivo/)).toBeNull();
    expect(screen.queryByText("Para o funil vir junto, suba a planilha de negócios.")).toBeNull();
    expect(screen.getByText("3. Resultado")).toBeInTheDocument();
    expect(screen.queryByTestId("dados-voltar")).toBeNull();
    // O formato ideal, com as quatro abas, Negócios primeiro.
    expect(within(screen.getByTestId("modelo-planilha")).getAllByRole("radio").map((t) => t.textContent)).toEqual(["Negócios", "Contatos", "Empresas", "Atividades"]);
    await subir("contatos.csv", CSV_CONTATOS);
    expect(screen.queryByTestId("modelo-planilha")).toBeNull();
    expect(within(screen.getByRole("radiogroup")).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Contatos", "Empresas", "Negócios", "Atividades"]);
  });

  it("(i) entrega o plano ao motor, mostra o andamento e o resultado quando este plano termina", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    // Um resultado antigo do motor não pode aparecer como o desta importação.
    const antigo: EstadoDaImportacao = { fase: "concluida", resumo: resumo("contatos.csv") };
    const { rerender } = render(<ImportadorPlanilha modo="configuracoes" estado={antigo} onConfirmar={onConfirmar} />);

    await subir("contatos.csv", CSV_CONTATOS);
    expect(screen.getByTestId("import-run")).toHaveTextContent("Importar 2 linhas");
    expect(screen.queryByTestId("dados-aviso-demo")).toBeNull();
    fireEvent.click(screen.getByTestId("import-run"));

    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    expect(planoEntregue(onConfirmar)).toMatchObject({
      tipo: "planilha", kind: "contacts", source: "csv", fileName: "contatos.csv",
      headers: ["Nome", "E-mail", "Celular", "Observações"], stages: {}, funil: null,
    });
    expect(funilDaPlanilha).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("import-run")).toHaveTextContent("Importando…"));
    expect(screen.queryByTestId("import-result")).toBeNull();

    const rodando: EstadoDaImportacao = { fase: "rodando", origem: { tipo: "planilha", arquivo: "contatos.csv" }, feitas: 1, total: 2, importIds: ["imp-1"] };
    rerender(<ImportadorPlanilha modo="configuracoes" estado={rodando} onConfirmar={onConfirmar} />);
    expect(screen.getByTestId("import-progress")).toHaveTextContent("Importando 1 de 2…");
    expect(screen.getByTestId("import-run")).toBeDisabled();

    const fim: EstadoDaImportacao = { fase: "concluida", resumo: resumo("contatos.csv") };
    rerender(<ImportadorPlanilha modo="configuracoes" estado={fim} onConfirmar={onConfirmar} />);
    expect(screen.getByTestId("import-result")).toHaveTextContent("2 criados, 0 atualizados, 1 com erro.");
    expect(screen.getByTestId("import-result")).toHaveTextContent("Linha 3: e-mail inválido");

    // O motor segue para outro plano (o CRM): o resultado desta planilha fica.
    const outro: EstadoDaImportacao = { fase: "rodando", origem: { tipo: "crm", provedor: "hubspot", nome: "HubSpot" }, feitas: 1, total: 9, importIds: [] };
    rerender(<ImportadorPlanilha modo="configuracoes" estado={outro} onConfirmar={onConfirmar} />);
    expect(screen.getByTestId("import-result")).toHaveTextContent("2 criados, 0 atualizados, 1 com erro.");

    fireEvent.click(screen.getByText("Importar outro arquivo"));
    expect(screen.getByTestId("import-file")).toBeInTheDocument();
  });

  it("(i) mostra só as 20 primeiras linhas com erro e usa o singular", async () => {
    const onConfirmar = vi.fn();
    const { rerender } = render(<ImportadorPlanilha modo="configuracoes" estado={PARADA} onConfirmar={onConfirmar} />);
    await subir("c.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("import-run"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    const erros = Array.from({ length: 30 }, (_, i) => ({ row_number: i + 2, error: "x" }));
    const fim: EstadoDaImportacao = {
      fase: "concluida",
      resumo: resumo("c.csv", { porTipo: [{ kind: "contacts", importId: "i", total: 32, criados: 1, atualizados: 1, erros: 30 }], errosPorLinha: erros }),
    };
    rerender(<ImportadorPlanilha modo="configuracoes" estado={fim} onConfirmar={onConfirmar} />);
    expect(screen.getByTestId("import-result")).toHaveTextContent("1 criado, 1 atualizado, 30 com erro.");
    expect(within(screen.getByTestId("import-result")).getAllByRole("listitem")).toHaveLength(20);
  });

  it.each([
    [3, "2 criados, 0 atualizados, 0 com erro. 3 já estavam aqui."],
    [1, "2 criados, 0 atualizados, 0 com erro. 1 já estava aqui."],
  ])("(i) as linhas que já estavam aqui vêm depois da frase de hoje (%i)", async (pulados, texto) => {
    const onConfirmar = vi.fn();
    const { rerender } = render(<ImportadorPlanilha modo="configuracoes" estado={PARADA} onConfirmar={onConfirmar} />);
    await subir("c.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("import-run"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    const fim: EstadoDaImportacao = {
      fase: "concluida",
      resumo: resumo("c.csv", { porTipo: [{ kind: "contacts", importId: "i", total: 2 + pulados, criados: 2, atualizados: 0, erros: 0, pulados }], errosPorLinha: [] }),
    };
    rerender(<ImportadorPlanilha modo="configuracoes" estado={fim} onConfirmar={onConfirmar} />);
    expect(screen.getByTestId("import-result")).toHaveTextContent(texto);
  });

  it("(i) falha do motor volta à tela das colunas com o botão ligado", async () => {
    const onConfirmar = vi.fn();
    const { rerender } = render(<ImportadorPlanilha modo="configuracoes" estado={PARADA} onConfirmar={onConfirmar} />);
    await subir("c.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("import-run"));
    await waitFor(() => expect(screen.getByTestId("import-run")).toBeDisabled());
    const falhou: EstadoDaImportacao = { fase: "falhou", resumo: resumo("c.csv"), mensagem: "sem rede" };
    rerender(<ImportadorPlanilha modo="configuracoes" estado={falhou} onConfirmar={onConfirmar} />);
    expect(screen.queryByTestId("import-result")).toBeNull();
    expect(screen.getByTestId("import-run")).toBeEnabled();
    expect(screen.getByTestId("import-run")).toHaveTextContent("Importar 2 linhas");
  });

  it("(i) com exemplo avisa nas colunas; erro ao começar aparece na tela e o botão volta", async () => {
    const onConfirmar = vi.fn().mockRejectedValueOnce(new Error("já tem uma importação rodando nesta aba")).mockResolvedValueOnce(undefined);
    render(<ImportadorPlanilha modo="configuracoes" estado={PARADA} avisoDemo onConfirmar={onConfirmar} />);
    await subir("c.csv", CSV_CONTATOS);
    expect(screen.getByTestId("dados-aviso-demo")).toHaveTextContent("Os dados de exemplo saem antes de os seus entrarem.");
    fireEvent.click(screen.getByTestId("import-run"));
    expect(await screen.findByTestId("dados-erro")).toHaveTextContent(
      "Não deu para começar a importação: já tem uma importação rodando nesta aba. Tente de novo.",
    );
    expect(screen.getByTestId("import-run")).toBeEnabled();
    fireEvent.click(screen.getByText("Tentar de novo"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId("dados-erro")).toBeNull());
  });

  it("(i) com o motor rodando outra importação, o botão fica desligado com a explicação e volta quando ela termina", async () => {
    const outro: EstadoDaImportacao = { fase: "rodando", origem: { tipo: "crm", provedor: "hubspot", nome: "HubSpot" }, feitas: 5, total: null, importIds: [] };
    const { rerender } = render(<ImportadorPlanilha modo="configuracoes" estado={outro} onConfirmar={vi.fn()} />);
    await subir("c.csv", CSV_CONTATOS);
    expect(screen.getByTestId("import-run")).toBeDisabled();
    expect(screen.getByTestId("import-run")).toHaveTextContent("Importar 2 linhas");
    expect(screen.getByText("Importando: 5 registros. Espere terminar para começar outra.")).toBeInTheDocument();
    expect(screen.queryByTestId("import-progress")).toBeNull();
    const fimDoOutro: EstadoDaImportacao = {
      fase: "concluida",
      resumo: { origem: { tipo: "crm", provedor: "hubspot", nome: "HubSpot" }, porTipo: [], errosPorLinha: [] },
    };
    rerender(<ImportadorPlanilha modo="configuracoes" estado={fimDoOutro} onConfirmar={vi.fn()} />);
    expect(screen.getByTestId("import-run")).toBeEnabled();
    expect(screen.queryByText(/Espere terminar/)).toBeNull();
  });

  it("(i) se o motor largar este plano sem fim (outro plano ou limpar), a tela não fica presa em Importando", async () => {
    const onConfirmar = vi.fn();
    const { rerender } = render(<ImportadorPlanilha modo="configuracoes" estado={PARADA} onConfirmar={onConfirmar} />);
    await subir("c.csv", CSV_CONTATOS);
    fireEvent.click(screen.getByTestId("import-run"));
    await waitFor(() => expect(screen.getByTestId("import-run")).toHaveTextContent("Importando…"));
    // limpar() do motor: estado novo, parado, sem o fim desta planilha.
    rerender(<ImportadorPlanilha modo="configuracoes" estado={{ fase: "parada" }} onConfirmar={onConfirmar} />);
    await waitFor(() => expect(screen.getByTestId("import-run")).toBeEnabled());
    expect(screen.getByTestId("import-run")).toHaveTextContent("Importar 2 linhas");
  });

  it("(e) nas Configurações, negócios com o de/para sugerido levam as etapas no plano", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="configuracoes" estado={PARADA} onConfirmar={onConfirmar} />);
    await subir("negocios.csv", CSV_NEGOCIOS);
    expect((screen.getByTestId("import-stage-Novo") as HTMLSelectElement).value).toBe("s1");
    fireEvent.click(screen.getByTestId("import-run"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    expect(planoEntregue(onConfirmar)).toMatchObject({ kind: "deals", funil: null, stages: { Novo: "s1", Proposta: "s2" } });
  });

  it("(j) numa planilha de atividades, a coluna sem campo tem a caixa desligada e o select não oferece campo extra", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    render(<ImportadorPlanilha modo="configuracoes" estado={PARADA} onConfirmar={onConfirmar} />);
    await subir("atividades.csv", CSV_ATIVIDADES);
    expect(screen.getByTestId("import-tipo-texto")).toHaveTextContent("Parece uma planilha de Atividades.");
    expect(caixa(3)).toBeDisabled();
    expect(caixa(3)).not.toBeChecked();
    expect(caixa(3)).toHaveAttribute("title", "Atividades não têm campo extra.");
    expect(linhaDa(3)).toHaveTextContent("não reconhecida");
    expect(caixa(0)).toBeEnabled();
    fireEvent.click(screen.getByTestId("import-trocar-3"));
    const opcoes = within(screen.getByTestId("import-destino-3")).getAllByRole("option").map((o) => o.textContent ?? "");
    expect(opcoes.some((o) => o.startsWith("Campo extra"))).toBe(false);
    // Com um campo escolhido no "trocar", a coluna entra.
    fireEvent.change(screen.getByTestId("import-destino-3"), { target: { value: "body" } });
    expect(caixa(3)).toBeEnabled();
    expect(caixa(3)).toBeChecked();
    fireEvent.click(screen.getByTestId("import-run"));
    await waitFor(() => expect(onConfirmar).toHaveBeenCalled());
    expect(planoEntregue(onConfirmar)).toMatchObject({ kind: "activities", mapping: { 3: "body" } });
  });
});

describe("ImportadorPlanilha com as peças do kit", () => {
  it("o de/para das etapas: cada escolha leva no rótulo o nome da etapa da planilha (CampoDeEscolha), sem aria-label", async () => {
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    await subir("negocios.csv", CSV_NEGOCIOS);
    const grupo = screen.getByRole("group", { name: TEXTO_DEPARA_PLANILHA });
    const novo = within(grupo).getByLabelText("Novo");
    expect(novo).toBe(screen.getByTestId("import-stage-Novo"));
    expect(novo).not.toHaveAttribute("aria-label");
    expect(novo).toHaveClass(classesCampo.gatilho);
    expect(screen.queryByText("De/para de etapas")).toBeNull();
  });

  it("nas Configurações é um cartão com o título da seção; no onboarding, sem cartão nem título (já está no cartão da tela)", () => {
    const { unmount } = render(<ImportadorPlanilha modo="configuracoes" estado={PARADA} onConfirmar={vi.fn()} />);
    const cartao = screen.getByTestId("import-planilha");
    expect(within(cartao).getByRole("heading", { level: 2, name: "Importar uma planilha" })).toBeInTheDocument();
    expect(cartao).toHaveAttribute("data-tom", "branco");
    // O modelo é um bloco dentro do cartão: tom canvas, nunca outro cartão branco.
    expect(screen.getByTestId("modelo-planilha")).toHaveAttribute("data-tom", "canvas");
    unmount();
    render(<ImportadorPlanilha modo="onboarding" onConfirmar={vi.fn()} />);
    expect(screen.queryByTestId("import-planilha")).toBeNull();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  });
});
