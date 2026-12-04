import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chaveFerramenta, comArtigo, guardarFerramenta, interpretarFerramenta, lerFerramenta, ligarFerramentaAoDestino, linkDaConexao, linkDoStudio,
  marcarConvite, mesmoSistema, nomeNormalizado, objetivoPara, reiniciarFerramentasDoBanco, relerFerramentas, semTabela, tipoDaFerramenta, useFerramentaDaOrg,
  situacaoDoSistema, useSistemasDaOrg,
} from "./ferramentaExterna";
import { criarBancoFalso } from "./ferramentaExterna.falso";

const { falso } = vi.hoisted(() => ({ falso: { atual: null as ReturnType<typeof criarBancoFalso> | null } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => falso.atual!.from(t) } }));
falso.atual = criarBancoFalso();
const banco = falso.atual;

/** Deixa as consultas (microtarefas) e a fila terminarem. */
const assentar = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });

beforeEach(() => {
  banco.limpar();
  reiniciarFerramentasDoBanco();
});
afterEach(async () => { await assentar(); });

describe("interpretarFerramenta", () => {
  it.each([
    ["Não", { usa: false, nome: null }],
    ["não usamos", { usa: false, nome: null }],
    ["Nenhum, por enquanto.", { usa: false, nome: null }],
    ["Sim, o Bling", { usa: true, nome: "Bling" }],
    ["usamos o Omie e uma planilha", { usa: true, nome: "Omie" }],
    ["Sim", { usa: true, nome: null }],
    ["Sim, um ERP", { usa: true, nome: null }],
    ["RD Station", { usa: true, nome: "RD Station" }],
    ["rdstation", { usa: true, nome: "RD Station" }],
    ["a gente usa o hubspot!", { usa: true, nome: "HubSpot" }],
    ["Sim, usamos o Gestor Pro para tudo", { usa: true, nome: "Gestor Pro" }],
    ["Vhsys", { usa: true, nome: "Vhsys" }],
    ["só uma planilha", { usa: true, nome: "planilha" }],
    ["não sei", { usa: null, nome: null }],
    ["talvez", { usa: null, nome: null }],
    ["", { usa: null, nome: null }],
    ["A gente vende pelo Instagram e fecha tudo no papel mesmo, bem manual", { usa: null, nome: null }],
  ])("%s", (texto, esperado) => {
    expect(interpretarFerramenta(texto)).toEqual(esperado);
  });

  it("artigo, objetivo e link do Studio", () => {
    expect(comArtigo("Bling")).toBe("o Bling");
    expect(comArtigo("planilha")).toBe("a planilha");
    expect(comArtigo(null)).toBe("o sistema da empresa");
    expect(objetivoPara("Bling")).toBe("Quando um negócio for ganho, cadastrar o cliente e mandar o pedido para o Bling.");
    const url = new URL(linkDoStudio("Conta Azul"), "https://x.test");
    expect(url.pathname).toBe("/integracoes/implementacao");
    expect(url.searchParams.get("ferramenta")).toBe("Conta Azul");
    expect(url.searchParams.get("objetivo")).toBe(objetivoPara("Conta Azul"));
    expect(url.searchParams.has("ferramenta_id")).toBe(false);
    expect(new URL(linkDoStudio(null), "https://x.test").searchParams.has("ferramenta")).toBe(false);
    const comId = new URL(linkDoStudio("Bling", "00000000-0000-4000-8000-000000000001"), "https://x.test");
    expect(comId.searchParams.get("ferramenta_id")).toBe("00000000-0000-4000-8000-000000000001");
  });

  it.each([
    ["Bling", "erp"], ["Omie", "erp"], ["Gestão Click", "erp"], ["SAP", "erp"], ["Olist", "erp"],
    ["RD Station", "crm"], ["Pipedrive", "crm"], ["Bitrix24", "crm"], ["HubSpot", "crm"],
    ["Conta Azul", "financeiro"], ["Nibo", "financeiro"], ["Granatum", "financeiro"],
    ["Excel", "planilha"], ["Google Planilhas", "planilha"], ["planilha", "planilha"],
    ["Gestor Pro", "outro"], [null, "outro"], ["", "outro"],
  ])("tipoDaFerramenta(%s) = %s", (nome, tipo) => {
    expect(tipoDaFerramenta(nome)).toBe(tipo);
  });

  it("reconhece a tabela ausente pelo código ou pela mensagem", () => {
    expect(semTabela({ code: "PGRST205" })).toBe(true);
    expect(semTabela({ code: "42P01" })).toBe(true);
    expect(semTabela({ message: "relation \"public.ferramentas_da_empresa\" does not exist" })).toBe(true);
    expect(semTabela({ code: "42501", message: "permission denied" })).toBe(false);
    expect(semTabela(null)).toBe(false);
  });

  it("coluna ou função inexistente não é tabela ausente (42703, 42883)", () => {
    expect(semTabela({ code: "42703", message: "column ferramentas_da_empresa.tipo does not exist" })).toBe(false);
    expect(semTabela({ code: "42883", message: "function public.org_admin(uuid) does not exist" })).toBe(false);
    expect(semTabela({ message: "Could not find the table 'public.ferramentas_da_empresa' in the schema cache" })).toBe(true);
  });
});

describe("armazenamento por organização (sem a tabela no banco)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    banco.semTabela = true;
  });
  afterEach(() => vi.restoreAllMocks());

  it("guarda com convite pendente quando usa; sem convite quando não usa; marca o convite", () => {
    expect(lerFerramenta("org-1")).toBeNull();
    const r = guardarFerramenta("org-1", { usa: true, nome: "Bling" });
    expect(r).toMatchObject({ usa: true, nome: "Bling", convite: "pendente" });
    expect(JSON.parse(window.localStorage.getItem(chaveFerramenta("org-1"))!)).toMatchObject({ usa: true, nome: "Bling", convite: "pendente" });
    expect(lerFerramenta("org-2")).toBeNull();
    expect(marcarConvite("org-1", "dispensado")?.convite).toBe("dispensado");
    expect(lerFerramenta("org-1")?.convite).toBe("dispensado");
    expect(guardarFerramenta("org-2", { usa: false, nome: null })?.convite).toBe("dispensado");
    expect(guardarFerramenta(null, { usa: true, nome: "X" })).toBeNull();
    expect(marcarConvite("org-3", "aberto")).toBeNull();
  });

  it("registro estragado vale como nada", () => {
    window.localStorage.setItem(chaveFerramenta("org-1"), "{não é json");
    expect(lerFerramenta("org-1")).toBeNull();
  });

  it("sem localStorage (modo privado): nada quebra e nada é lido", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("SecurityError"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("QuotaExceededError"); });
    expect(guardarFerramenta("org-1", { usa: true, nome: "Bling" })).toBeNull();
    expect(lerFerramenta("org-1")).toBeNull();
    expect(marcarConvite("org-1", "aberto")).toBeNull();
    const { result } = renderHook(() => useFerramentaDaOrg("org-1"));
    expect(result.current.usa).toBe(false);
    expect(() => act(() => result.current.marcarConvite("aberto"))).not.toThrow();
  });

  it("o hook acompanha as gravações desta aba e de outra", () => {
    const { result } = renderHook(() => useFerramentaDaOrg("org-1"));
    expect(result.current.registro).toBeNull();
    act(() => { guardarFerramenta("org-1", { usa: true, nome: "Omie" }); });
    expect(result.current).toMatchObject({ usa: true, nome: "Omie" });
    expect(result.current.registro?.convite).toBe("pendente");
    act(() => result.current.marcarConvite("aberto"));
    expect(result.current.registro?.convite).toBe("aberto");
    // Outra aba gravou: o evento `storage` avisa.
    act(() => {
      window.localStorage.setItem(chaveFerramenta("org-1"), JSON.stringify({ usa: false, nome: null, convite: "dispensado", em: "" }));
      window.dispatchEvent(new StorageEvent("storage", { key: chaveFerramenta("org-1") }));
    });
    expect(result.current.usa).toBe(false);
    expect(result.current.nome).toBeNull();
  });
});

describe("ferramentas no banco", () => {
  const ORG = "org-1";
  const linha = (campos: Record<string, unknown>) => ({
    id: "00000000-0000-4000-8000-0000000000a1", org_id: ORG, nome: "Bling", tipo: "erp", origem: "onboarding", status: "a_conectar",
    webhook_endpoint_id: null, created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z", ...campos,
  });
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("lê da tabela: a da vez é a a_conectar mais recente, com o id", async () => {
    banco.linhas.push(
      linha({ id: "00000000-0000-4000-8000-0000000000a1", nome: "Omie", created_at: "2026-11-01T10:00:00.000Z" }),
      linha({ id: "00000000-0000-4000-8000-0000000000a2", nome: "Pipedrive", origem: "studio", created_at: "2026-11-05T10:00:00.000Z" }),
      linha({ id: "00000000-0000-4000-8000-0000000000a3", nome: "Tiny", origem: "studio", status: "dispensada", created_at: "2026-11-06T10:00:00.000Z" }),
      linha({ id: "00000000-0000-4000-8000-0000000000b1", org_id: "org-2", nome: "SAP", created_at: "2026-11-07T10:00:00.000Z" }),
    );
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    expect(result.current).toMatchObject({ usa: true, nome: "Pipedrive", id: "00000000-0000-4000-8000-0000000000a2" });
    expect(result.current.registro?.convite).toBe("pendente");
    expect(banco.chamadas[0]).toMatchObject({ op: "select", filtros: { org_id: ORG } });
  });

  it("o banco manda sobre este aparelho: sem linha a_conectar, sem convite", async () => {
    window.localStorage.setItem(chaveFerramenta(ORG), JSON.stringify({ usa: true, nome: "Bling", convite: "pendente", em: "" }));
    banco.linhas.push(linha({ status: "conectada", webhook_endpoint_id: "ep-1" }));
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    expect(result.current.usa).toBe(false);
    expect(result.current.registro).toBeNull();
  });

  it("sem a tabela, vale o localStorage como antes, sem erro", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    banco.semTabela = true;
    window.localStorage.setItem(chaveFerramenta(ORG), JSON.stringify({ usa: true, nome: "Bling", convite: "pendente", em: "" }));
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    expect(result.current).toMatchObject({ usa: true, nome: "Bling", id: null });
    // Gravar também não tenta de novo nem avisa: a tabela não existe.
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); });
    await assentar();
    expect(result.current.nome).toBe("Omie");
    expect(banco.chamadas.filter((c) => c.op !== "select")).toHaveLength(0);
    expect(aviso).not.toHaveBeenCalled();
  });

  it("erro de leitura (rede, permissão): trata como sem ferramenta, sem quebrar", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    banco.erroNaLeitura = { code: "42501", message: "permission denied" };
    window.localStorage.setItem(chaveFerramenta(ORG), JSON.stringify({ usa: true, nome: "Bling", convite: "pendente", em: "" }));
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    expect(result.current.usa).toBe(false);
  });

  it("“sim” e depois o nome: uma linha só, de origem onboarding, com o nome e o tipo", async () => {
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    act(() => {
      guardarFerramenta(ORG, { usa: true, nome: null });
      guardarFerramenta(ORG, { usa: true, nome: "Bling" });
    });
    // Enquanto grava, vale a resposta deste aparelho.
    expect(result.current).toMatchObject({ usa: true, nome: "Bling" });
    await assentar();
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ org_id: ORG, nome: "Bling", tipo: "erp", origem: "onboarding", status: "a_conectar" });
    expect(result.current).toMatchObject({ usa: true, nome: "Bling", id: banco.linhas[0].id });
    // Responder de novo atualiza a mesma linha; "não" só dispensa o convite (achado 8 da revisão final), sem linha nova.
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); guardarFerramenta(ORG, { usa: false, nome: null }); });
    await assentar();
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ nome: "Omie", tipo: "erp", status: "dispensada" });
  });

  it("não mexe numa linha onboarding já conectada", async () => {
    banco.linhas.push(linha({ status: "conectada", webhook_endpoint_id: "ep-1" }));
    act(() => { guardarFerramenta(ORG, { usa: true, nome: null }); });
    await assentar();
    expect(banco.linhas[0]).toMatchObject({ nome: "Bling", status: "conectada" });
    expect(banco.chamadas.filter((c) => c.op === "update" || c.op === "insert")).toHaveLength(0);
  });

  it("“Agora não” grava dispensada; “Abrir o Studio” só marca este aparelho", async () => {
    banco.linhas.push(linha({}));
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    act(() => result.current.marcarConvite("aberto"));
    expect(result.current.registro?.convite).toBe("aberto");
    expect(result.current.usa).toBe(true);
    await assentar();
    expect(banco.linhas[0].status).toBe("a_conectar");
    expect(banco.chamadas.some((c) => c.op === "update")).toBe(false);

    act(() => result.current.marcarConvite("dispensado"));
    expect(result.current.usa).toBe(false);
    await assentar();
    expect(banco.linhas[0].status).toBe("dispensada");
    expect(banco.chamadas.find((c) => c.op === "update")).toMatchObject({ filtros: { id: linha({}).id }, valores: { status: "dispensada" } });
  });

  it("ligarFerramentaAoDestino: com id conecta a linha; sem id acha pelo nome ou cria de origem studio", async () => {
    banco.linhas.push(linha({ nome: null }));
    await ligarFerramentaAoDestino(ORG, { id: linha({}).id, nome: "Bling", endpointId: "ep-1" });
    expect(banco.linhas[0]).toMatchObject({ status: "conectada", webhook_endpoint_id: "ep-1", nome: "Bling", tipo: "erp" });

    banco.linhas.push(linha({ id: "00000000-0000-4000-8000-0000000000c1", nome: "RD Station", origem: "manual" }));
    await ligarFerramentaAoDestino(ORG, { nome: "  rd station ", endpointId: "ep-2" });
    expect(banco.linhas[1]).toMatchObject({ status: "conectada", webhook_endpoint_id: "ep-2", nome: "RD Station" });

    await ligarFerramentaAoDestino(ORG, { nome: "Conta Azul", endpointId: "ep-3" });
    expect(banco.linhas).toHaveLength(3);
    expect(banco.linhas[2]).toMatchObject({ org_id: ORG, nome: "Conta Azul", tipo: "financeiro", origem: "studio", status: "conectada", webhook_endpoint_id: "ep-3" });
  });

  it("ligarFerramentaAoDestino nunca rejeita: erro vira aviso; sem tabela, nada", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    banco.erroNaLeitura = { code: "08006", message: "rede caiu" };
    await expect(ligarFerramentaAoDestino(ORG, { nome: "Bling", endpointId: "ep-1" })).resolves.toBeUndefined();
    expect(aviso).toHaveBeenCalled();
    banco.limpar();
    reiniciarFerramentasDoBanco();
    banco.semTabela = true;
    await expect(ligarFerramentaAoDestino(ORG, { nome: "Bling", endpointId: "ep-1" })).resolves.toBeUndefined();
    await expect(ligarFerramentaAoDestino(null, { nome: "Bling", endpointId: "ep-1" })).resolves.toBeUndefined();
    expect(banco.linhas).toHaveLength(0);
  });
});

describe("contrato novo (conexões dos sistemas)", () => {
  const ORG = "org-1";
  const linha = (campos: Record<string, unknown>) => ({
    id: "00000000-0000-4000-8000-0000000000a1", org_id: ORG, nome: "Bling", tipo: "erp", sistema: "bling", origem: "conversa", status: "conectando",
    webhook_endpoint_id: null, created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z", ...campos,
  });
  /** Chama o banco falso direto, como o cliente do Supabase. */
  const direto = () => banco.from("ferramentas_da_empresa") as {
    insert: (v: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code: string } | null }>;
    update: (v: Record<string, unknown>) => { eq: (k: string, v: unknown) => PromiseLike<{ data: unknown; error: { code: string } | null }> };
  };
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["Bling", "bling"],
    ["  Conta   Azul ", "conta azul"],
    ["RD\tStation\n", "rd station"],
    ["Gestão Click", "gestão click"],
    ["   ", null],
    [null, null],
  ])("nomeNormalizado(%j) = %j, igual ao banco", (nome, esperado) => {
    expect(nomeNormalizado(nome)).toBe(esperado);
  });

  it("linkDaConexao leva à conversa, com o id quando há", () => {
    expect(linkDaConexao("00000000-0000-4000-8000-0000000000a1")).toBe("/integracoes/conectar?ferramenta_id=00000000-0000-4000-8000-0000000000a1");
    expect(linkDaConexao(null)).toBe("/integracoes/conectar");
    expect(linkDaConexao()).toBe("/integracoes/conectar");
  });

  it("a resposta do onboarding grava o sistema do catálogo quando reconhece Bling, Omie ou Tiny", async () => {
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
    await assentar();
    expect(banco.linhas[0]).toMatchObject({ nome: "Bling", tipo: "erp", sistema: "bling", origem: "onboarding", status: "a_conectar" });
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); });
    await assentar();
    expect(banco.linhas[0]).toMatchObject({ nome: "Omie", sistema: "omie" });
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Gestor Pro" }); });
    await assentar();
    expect(banco.linhas[0]).toMatchObject({ nome: "Gestor Pro", sistema: null, tipo: "outro" });
    expect(banco.linhas).toHaveLength(1);
  });

  it("a conversa já tem o sistema: a resposta do onboarding não duplica nem avisa erro", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    banco.linhas.push(linha({ nome: "Bling ERP" }));
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
    await assentar();
    expect(banco.linhas).toHaveLength(1);
    // Uma linha onboarding sem nome, depois o nome de um sistema que a conversa já tem: fica como estava.
    banco.linhas.push(linha({ id: "00000000-0000-4000-8000-0000000000a2", nome: null, sistema: null, origem: "onboarding", status: "a_conectar" }));
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
    await assentar();
    expect(banco.linhas[1]).toMatchObject({ nome: null, sistema: null });
    expect(aviso).not.toHaveBeenCalled();
  });

  it("não mexe na linha onboarding que a conversa de conexão já usa; o outro sistema ganha a linha dele", async () => {
    banco.linhas.push(linha({ origem: "onboarding", status: "conectando" }));
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); });
    await assentar();
    expect(banco.linhas[0]).toMatchObject({ nome: "Bling", sistema: "bling", status: "conectando" });
    expect(banco.chamadas.some((c) => c.op === "update")).toBe(false);
    // Achado 2 da revisão final: o Omie não se perde.
    expect(banco.linhas[1]).toMatchObject({ nome: "Omie", sistema: "omie", origem: "conversa", status: "a_conectar" });
  });

  it("ligarFerramentaAoDestino acha a linha pelo sistema, mesmo com outro nome", async () => {
    banco.linhas.push(linha({ nome: "Bling ERP", status: "desconectada" }));
    await ligarFerramentaAoDestino(ORG, { nome: "bling", endpointId: "ep-1" });
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ status: "conectada", webhook_endpoint_id: "ep-1", nome: "Bling ERP" });
    // Sem id e fora do catálogo: cria de origem studio, sem sistema.
    await ligarFerramentaAoDestino(ORG, { nome: "Gestor  Pro", endpointId: "ep-2" });
    expect(banco.linhas[1]).toMatchObject({ nome: "Gestor  Pro", sistema: null, origem: "studio", status: "conectada" });
    await ligarFerramentaAoDestino(ORG, { nome: "gestor pro", endpointId: "ep-3" });
    expect(banco.linhas).toHaveLength(2);
    expect(banco.linhas[1].webhook_endpoint_id).toBe("ep-3");
  });

  it("C-8: o Studio nunca liga ao destino dele uma linha de conexão (com segredo): ela fica como está, com aviso, e nada é criado", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const conexao = linha({ status: "conectada", webhook_endpoint_id: "ep-conexao", segredo: "conexao_1a2b3c4d" });
    banco.linhas.push(structuredClone(conexao));
    // pelo id que veio no link do Studio
    await ligarFerramentaAoDestino(ORG, { id: conexao.id, nome: "Bling", endpointId: "ep-studio" });
    // pelo sistema do catálogo
    await ligarFerramentaAoDestino(ORG, { nome: "Bling", endpointId: "ep-studio" });
    // pelo nome normalizado, fora do catálogo
    banco.linhas.push(linha({ id: "00000000-0000-4000-8000-0000000000c2", nome: "Gestor Pro", sistema: null, status: "conectando", segredo: "conexao_99887766" }));
    await ligarFerramentaAoDestino(ORG, { nome: "gestor  pro", endpointId: "ep-studio-2" });
    expect(banco.linhas).toHaveLength(2);
    expect(banco.linhas[0]).toMatchObject({ status: "conectada", webhook_endpoint_id: "ep-conexao", segredo: "conexao_1a2b3c4d" });
    expect(banco.linhas[1]).toMatchObject({ status: "conectando", webhook_endpoint_id: null, segredo: "conexao_99887766" });
    expect(banco.chamadas.some((c) => c.op === "update" || c.op === "insert")).toBe(false);
    expect(aviso).toHaveBeenCalledTimes(3);
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining("conexão"), conexao.id);
  });

  it("C-8: a linha do onboarding que já virou conexão (com segredo) também não é ligada pelo Studio", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    banco.linhas.push(linha({ nome: null, sistema: null, origem: "onboarding", status: "a_conectar", segredo: "conexao_0a0b0c0d" }));
    await ligarFerramentaAoDestino(ORG, { nome: "Conta Azul", endpointId: "ep-studio" });
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ status: "a_conectar", webhook_endpoint_id: null, nome: null });
    expect(banco.chamadas.some((c) => c.op === "update" || c.op === "insert")).toBe(false);
  });

  it("useSistemasDaOrg lista as linhas da org; sem tabela, nenhuma", async () => {
    banco.linhas.push(
      linha({}),
      linha({ id: "00000000-0000-4000-8000-0000000000a2", nome: "Omie", sistema: "omie", status: "conectada", webhook_endpoint_id: "ep-1", created_at: "2026-11-06T11:00:00.000Z" }),
      linha({ id: "00000000-0000-4000-8000-0000000000b1", org_id: "org-2", nome: "Tiny", sistema: "tiny" }),
    );
    const { result } = renderHook(() => useSistemasDaOrg(ORG));
    expect(result.current).toEqual({ linhas: [], pronto: false, semTabela: false });
    await assentar();
    expect(result.current.pronto).toBe(true);
    expect(result.current.linhas.map((l) => l.nome)).toEqual(["Omie", "Bling"]);
    expect(result.current.linhas[0]).toMatchObject({ sistema: "omie", status: "conectada" });

    reiniciarFerramentasDoBanco();
    banco.semTabela = true;
    const sem = renderHook(() => useSistemasDaOrg("org-3"));
    await assentar();
    // C11: quem mostra a entrada da conversa sabe que a tabela não existe.
    expect(sem.result.current).toEqual({ linhas: [], pronto: false, semTabela: true });
    const ferramenta = renderHook(() => useFerramentaDaOrg("org-3"));
    await assentar();
    expect(ferramenta.result.current.semTabela).toBe(true);
  });

  it("C12: relerFerramentas relê na hora (depois de conectar ou desconectar), sem esperar os 30 s", async () => {
    banco.linhas.push(linha({ status: "conectando", webhook_endpoint_id: null }));
    const { result } = renderHook(() => useSistemasDaOrg(ORG));
    await assentar();
    expect(result.current.linhas[0].status).toBe("conectando");
    banco.linhas[0].status = "conectada";
    banco.linhas[0].webhook_endpoint_id = "ep-1";
    await act(async () => { await relerFerramentas(ORG); });
    expect(result.current.linhas[0].status).toBe("conectada");
  });

  it("C14: o artigo da planilha", () => {
    expect(comArtigo("planilha")).toBe("a planilha");
    expect(comArtigo("Planilhas do Google")).toBe("as Planilhas do Google");
    expect(comArtigo("Google Planilhas")).toBe("o Google Planilhas");
    expect(comArtigo("Excel")).toBe("o Excel");
  });

  describe("o banco falso imita a migration", () => {
    it("várias linhas sem nome na mesma org; o nome normalizado é único quando existe", async () => {
      expect((await direto().insert({ org_id: ORG, nome: null, origem: "manual" })).error).toBeNull();
      expect((await direto().insert({ org_id: ORG, nome: null, origem: "conversa" })).error).toBeNull();
      expect((await direto().insert({ org_id: ORG, nome: "Conta  Azul", origem: "manual" })).error).toBeNull();
      expect((await direto().insert({ org_id: ORG, nome: " conta azul", origem: "studio" })).error).toMatchObject({ code: "23505" });
      expect((await direto().insert({ org_id: "org-2", nome: "Conta Azul", origem: "studio" })).error).toBeNull();
      expect(banco.linhas).toHaveLength(4);
    });

    it("um sistema por org; uma linha onboarding por org", async () => {
      expect((await direto().insert({ org_id: ORG, nome: "Bling", sistema: "bling", origem: "conversa" })).error).toBeNull();
      expect((await direto().insert({ org_id: ORG, nome: "Bling ERP", sistema: "bling", origem: "studio" })).error).toMatchObject({ code: "23505" });
      expect((await direto().insert({ org_id: ORG, nome: null, origem: "onboarding" })).error).toBeNull();
      expect((await direto().insert({ org_id: ORG, nome: "Outro", origem: "onboarding" })).error).toMatchObject({ code: "23505" });
      const id = banco.linhas[1].id;
      expect((await direto().update({ sistema: "bling" }).eq("id", id)).error).toMatchObject({ code: "23505" });
      expect(banco.linhas[1].sistema).toBeNull();
    });

    it("origem obrigatória; nome só de espaços, status, origem e sistema fora do formato são recusados", async () => {
      expect((await direto().insert({ org_id: ORG, nome: "Bling" })).error).toMatchObject({ code: "23502" });
      expect((await direto().insert({ org_id: ORG, nome: "   ", origem: "manual" })).error).toMatchObject({ code: "23514" });
      expect((await direto().insert({ org_id: ORG, nome: "X", origem: "app" })).error).toMatchObject({ code: "23514" });
      expect((await direto().insert({ org_id: ORG, nome: "X", origem: "manual", status: "ligada" })).error).toMatchObject({ code: "23514" });
      expect((await direto().insert({ org_id: ORG, nome: "X", origem: "manual", sistema: "Bling" })).error).toMatchObject({ code: "23514" });
      expect(banco.linhas).toHaveLength(0);
    });

    it("o gatilho: conectada sem destino vira desconectada; destino de outra org é recusado", async () => {
      await direto().insert({ org_id: ORG, nome: "Bling", origem: "conversa", status: "conectada" });
      expect(banco.linhas[0].status).toBe("desconectada");
      const id = banco.linhas[0].id;
      await direto().update({ status: "conectada", webhook_endpoint_id: "ep-1" }).eq("id", id);
      expect(banco.linhas[0]).toMatchObject({ status: "conectada", webhook_endpoint_id: "ep-1" });
      // O destino foi apagado (on delete set null): a linha fica desconectada.
      await direto().update({ webhook_endpoint_id: null }).eq("id", id);
      expect(banco.linhas[0].status).toBe("desconectada");

      banco.destinos = { "ep-1": ORG, "ep-9": "org-2" };
      expect((await direto().update({ status: "conectada", webhook_endpoint_id: "ep-9" }).eq("id", id)).error).toMatchObject({ code: "23514" });
      expect(banco.linhas[0].webhook_endpoint_id).toBeNull();
      expect((await direto().update({ status: "conectada", webhook_endpoint_id: "ep-1" }).eq("id", id)).error).toBeNull();
      expect(banco.linhas[0].status).toBe("conectada");
    });
  });
});

describe("achados da revisão", () => {
  const ORG = "org-1";
  const ID = "00000000-0000-4000-8000-0000000000a1";
  const linha = (campos: Record<string, unknown>) => ({
    id: ID, org_id: ORG, nome: "Bling", tipo: "erp", origem: "onboarding", status: "a_conectar",
    webhook_endpoint_id: null, created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z", ...campos,
  });
  const guardarLocal = (r: Record<string, unknown>) =>
    window.localStorage.setItem(chaveFerramenta(ORG), JSON.stringify({ usa: true, nome: "Bling", convite: "pendente", em: "", ...r }));
  const inserts = () => banco.chamadas.filter((c) => c.op === "insert");
  let aviso: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    window.localStorage.clear();
    aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  describe("1. a resposta que ficou só neste aparelho chega ao banco", () => {
    it("insert do onboarding que falha por rede: 1 nova tentativa, e o convite fica", async () => {
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      banco.erroNoInsert = { code: "08006", message: "rede caiu" };
      banco.vezesComErroNoInsert = 1;
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
      await assentar();
      expect(inserts()).toHaveLength(2);
      expect(banco.linhas).toHaveLength(1);
      expect(banco.linhas[0]).toMatchObject({ origem: "onboarding", nome: "Bling", status: "a_conectar" });
      expect(result.current).toMatchObject({ usa: true, nome: "Bling", id: banco.linhas[0].id });
    });

    it("falha de novo: avisa no console e não repete na sessão", async () => {
      const { result, rerender } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      banco.erroNoInsert = { code: "42501", message: "new row violates row-level security policy" };
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
      await assentar();
      expect(inserts()).toHaveLength(2);
      expect(aviso).toHaveBeenCalled();
      rerender();
      act(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("online")); });
      await assentar();
      expect(inserts()).toHaveLength(2);
      expect(result.current.usa).toBe(false);
    });

    it("respondida antes da migration: depois dela, o registro do onboarding é gravado", async () => {
      banco.semTabela = true;
      const a = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); });
      await assentar();
      a.unmount();
      banco.semTabela = false;
      reiniciarFerramentasDoBanco();
      const b = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(banco.linhas).toHaveLength(1);
      expect(banco.linhas[0]).toMatchObject({ org_id: ORG, nome: "Omie", tipo: "erp", origem: "onboarding", status: "a_conectar" });
      expect(b.result.current).toMatchObject({ usa: true, nome: "Omie", id: banco.linhas[0].id });
      expect(b.result.current.registro?.convite).toBe("pendente");
    });

    it("leva o estado do convite: dispensado vira dispensada", async () => {
      guardarLocal({ convite: "dispensado" });
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(banco.linhas).toHaveLength(1);
      expect(banco.linhas[0]).toMatchObject({ origem: "onboarding", status: "dispensada" });
      expect(result.current.usa).toBe(false);
    });

    it("leva o estado do convite: aberto vira a_conectar e fica aberto neste aparelho", async () => {
      guardarLocal({ convite: "aberto", nome: null });
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(banco.linhas).toHaveLength(1);
      expect(banco.linhas[0]).toMatchObject({ origem: "onboarding", status: "a_conectar", nome: null });
      expect(result.current).toMatchObject({ usa: true, id: banco.linhas[0].id });
      expect(result.current.registro?.convite).toBe("aberto");
    });

    it("com linha de onboarding no banco, não grava nada", async () => {
      guardarLocal({});
      banco.linhas.push(linha({ status: "dispensada" }));
      renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(inserts()).toHaveLength(0);
      expect(banco.chamadas.filter((c) => c.op === "update")).toHaveLength(0);
    });
  });

  describe("5. UPDATE sem linhas (RLS de membro) e 23505 no UPDATE", () => {
    it("“Agora não” de quem não é admin: o UPDATE não atinge linha e vira aviso", async () => {
      banco.linhas.push(linha({}));
      banco.updateSemLinhas = true;
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      act(() => result.current.marcarConvite("dispensado"));
      await assentar();
      expect(banco.linhas[0].status).toBe("a_conectar");
      expect(aviso).toHaveBeenCalledWith(expect.stringContaining("Não deu para gravar"), expect.objectContaining({ message: expect.stringContaining("Nenhuma linha") }));
    });

    it("ligar com id de quem não é admin: não rejeita, avisa", async () => {
      banco.linhas.push(linha({}));
      banco.updateSemLinhas = true;
      await expect(ligarFerramentaAoDestino(ORG, { id: ID, nome: "Bling", endpointId: "ep-1" })).resolves.toBeUndefined();
      expect(banco.linhas[0].status).toBe("a_conectar");
      expect(aviso).toHaveBeenCalled();
    });

    it("8. ligar com id e um nome que outra linha já tem: liga sem o nome", async () => {
      banco.linhas.push(
        linha({ nome: null, tipo: "outro" }),
        linha({ id: "00000000-0000-4000-8000-0000000000b1", nome: "Bling", origem: "studio", status: "conectada", webhook_endpoint_id: "ep-velho", created_at: "2026-11-05T10:00:00.000Z" }),
      );
      await ligarFerramentaAoDestino(ORG, { id: ID, nome: "Bling", endpointId: "ep-novo" });
      expect(banco.linhas[0]).toMatchObject({ status: "conectada", webhook_endpoint_id: "ep-novo", nome: null });
      expect(aviso).not.toHaveBeenCalled();
    });

    it("onboarding: trocar para um nome que outra linha já tem não quebra", async () => {
      banco.linhas.push(
        linha({}),
        linha({ id: "00000000-0000-4000-8000-0000000000b1", nome: "Omie", origem: "studio", status: "conectada", webhook_endpoint_id: "ep-1" }),
      );
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); });
      await assentar();
      expect(banco.linhas[0]).toMatchObject({ nome: "Bling" });
      expect(aviso).not.toHaveBeenCalled();
    });
  });

  describe("6. relê ao voltar à aba e ao voltar a rede", () => {
    it("visível de novo depois de 30 s: relê; antes disso, não", async () => {
      vi.useFakeTimers();
      banco.linhas.push(linha({}));
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(result.current.usa).toBe(true);
      banco.linhas[0].status = "dispensada"; // outro aparelho disse "Agora não"
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
      await assentar();
      expect(banco.chamadas.filter((c) => c.op === "select")).toHaveLength(1);
      act(() => { vi.advanceTimersByTime(30_000); });
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
      await assentar();
      expect(banco.chamadas.filter((c) => c.op === "select")).toHaveLength(2);
      expect(result.current.usa).toBe(false);
      act(() => { vi.advanceTimersByTime(30_000); });
      act(() => { window.dispatchEvent(new Event("online")); });
      await assentar();
      expect(banco.chamadas.filter((c) => c.op === "select")).toHaveLength(3);
    });

    it("aba escondida não relê", async () => {
      vi.useFakeTimers();
      const oculto = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      act(() => { vi.advanceTimersByTime(60_000); document.dispatchEvent(new Event("visibilitychange")); });
      await assentar();
      expect(banco.chamadas.filter((c) => c.op === "select")).toHaveLength(1);
      oculto.mockRestore();
    });

    it("erro passageiro na 1ª leitura: 1 nova tentativa em 30 s", async () => {
      vi.useFakeTimers();
      banco.erroNaLeitura = { code: "08006", message: "rede caiu" };
      banco.linhas.push(linha({}));
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(result.current.usa).toBe(false);
      banco.erroNaLeitura = null;
      act(() => { vi.advanceTimersByTime(29_000); });
      await assentar();
      expect(banco.chamadas.filter((c) => c.op === "select")).toHaveLength(1);
      act(() => { vi.advanceTimersByTime(1_000); });
      await assentar();
      expect(banco.chamadas.filter((c) => c.op === "select")).toHaveLength(2);
      expect(result.current.usa).toBe(true);
    });

    it("releitura velha que volta depois do “Agora não” não traz o convite de volta", async () => {
      vi.useFakeTimers();
      banco.linhas.push(linha({}));
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(result.current.usa).toBe(true);
      // Volta à aba: a releitura fotografa o banco agora (a_conectar) e só responde depois.
      let soltar: () => void = () => {};
      banco.segurarProximaLeitura = new Promise<void>((r) => { soltar = r; });
      act(() => { vi.advanceTimersByTime(30_000); document.dispatchEvent(new Event("visibilitychange")); });
      // "Agora não" com a releitura ainda no caminho.
      act(() => { result.current.marcarConvite("dispensado"); });
      await assentar();
      expect(banco.linhas[0].status).toBe("dispensada");
      expect(result.current.usa).toBe(false);
      // A resposta velha chega por último e não vale.
      await act(async () => { soltar(); });
      await assentar();
      expect(result.current.usa).toBe(false);
    });

    it("só uma nova tentativa por erro, e nada depois que ninguém assina", async () => {
      vi.useFakeTimers();
      banco.erroNaLeitura = { code: "08006", message: "rede caiu" };
      const { unmount } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      act(() => { vi.advanceTimersByTime(30_000); });
      await assentar();
      act(() => { vi.advanceTimersByTime(120_000); });
      await assentar();
      expect(banco.chamadas.filter((c) => c.op === "select")).toHaveLength(2);
      unmount();
      act(() => { vi.advanceTimersByTime(60_000); document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("online")); });
      await assentar();
      expect(banco.chamadas.filter((c) => c.op === "select")).toHaveLength(2);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("7b. “sem tabela” é só a tabela: coluna que cita a tabela na mensagem é erro comum", () => {
    expect(semTabela({ code: "42703", message: 'column "nome" of relation "ferramentas_da_empresa" does not exist' })).toBe(false);
    expect(semTabela({ code: "42883", message: "function public.org_admin(uuid) does not exist" })).toBe(false);
    expect(semTabela({ code: "PGRST205", message: "Could not find the table 'public.ferramentas_da_empresa' in the schema cache" })).toBe(true);
    expect(semTabela({ code: "42P01", message: 'relation "public.ferramentas_da_empresa" does not exist' })).toBe(true);
    expect(semTabela({ message: 'relation "public.ferramentas_da_empresa" does not exist' })).toBe(true);
    expect(semTabela({ message: 'erro: column "x" of relation "ferramentas_da_empresa" does not exist' })).toBe(false);
  });

  it("7. coluna inexistente na leitura é erro comum (avisa), não “sem tabela”", async () => {
    guardarLocal({});
    banco.erroNaLeitura = { code: "42703", message: "column ferramentas_da_empresa.tipo does not exist" };
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    expect(result.current.usa).toBe(false);
    expect(aviso).toHaveBeenCalled();
  });

  it("9. sem id e sem linha com o nome: a linha do onboarding sem nome é a que conecta", async () => {
    banco.linhas.push(linha({ nome: null, tipo: "outro" }));
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    expect(result.current.usa).toBe(true);
    await act(() => ligarFerramentaAoDestino(ORG, { nome: "Bling", endpointId: "ep-1" }));
    await assentar();
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ status: "conectada", webhook_endpoint_id: "ep-1", nome: "Bling", tipo: "erp", origem: "onboarding" });
    expect(result.current.usa).toBe(false);
  });

  it("9. linha do onboarding já dispensada não é tomada: nasce a do Studio", async () => {
    banco.linhas.push(linha({ nome: null, tipo: "outro", status: "dispensada" }));
    await ligarFerramentaAoDestino(ORG, { nome: "Bling", endpointId: "ep-1" });
    expect(banco.linhas).toHaveLength(2);
    expect(banco.linhas[0].status).toBe("dispensada");
    expect(banco.linhas[1]).toMatchObject({ origem: "studio", status: "conectada", nome: "Bling" });
  });

  it("10. “Agora não” enquanto a resposta grava: dispensa no banco também", async () => {
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
    act(() => { marcarConvite(ORG, "dispensado"); });
    expect(result.current.registro?.convite).toBe("dispensado");
    await assentar();
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0].status).toBe("dispensada");
    expect(result.current.usa).toBe(false);
    expect(aviso).not.toHaveBeenCalled();
  });

  it("14. o falso devolve cópias: mudar a linha no banco não muda o que já foi lido", async () => {
    banco.linhas.push(linha({}));
    const { result, rerender } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    banco.linhas[0].status = "dispensada";
    banco.linhas[0].nome = "Outro";
    rerender();
    expect(result.current).toMatchObject({ usa: true, nome: "Bling" });
  });
});

describe("responder de novo reabre o convite (decisão 7)", () => {
  const ORG = "org-1";
  const ID = "00000000-0000-4000-8000-0000000000a1";
  const OUTRA = "00000000-0000-4000-8000-0000000000b1";
  const linha = (campos: Record<string, unknown>) => ({
    id: ID, org_id: ORG, nome: "Bling", tipo: "erp", sistema: "bling", origem: "onboarding", status: "dispensada",
    webhook_endpoint_id: null, created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z", ...campos,
  });
  const escritas = () => banco.chamadas.filter((c) => c.op === "update" || c.op === "insert");
  let aviso: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    window.localStorage.clear();
    aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["com o mesmo nome", "Bling", { nome: "Bling", sistema: "bling" }],
    ["com outro nome", "Omie", { nome: "Omie", sistema: "omie" }],
    ["sem nome", null, { nome: "Bling", sistema: "bling" }],
  ])("linha do onboarding dispensada + nova resposta “usa” %s: volta para a_conectar, com convite pendente mesmo se estava aberta aqui", async (_caso, nome, esperado) => {
    banco.linhas.push(linha({}));
    // O convite desta linha já tinha sido aberto neste aparelho.
    window.localStorage.setItem(`via:ferramenta:aberta:${ID}`, "1");
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    expect(result.current.usa).toBe(false);

    act(() => { guardarFerramenta(ORG, { usa: true, nome }); });
    await assentar();
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ ...esperado, origem: "onboarding", status: "a_conectar" });
    expect(result.current).toMatchObject({ usa: true, nome: esperado.nome, id: ID });
    expect(result.current.registro?.convite).toBe("pendente");
    expect(window.localStorage.getItem(`via:ferramenta:aberta:${ID}`)).toBeNull();
    expect(aviso).not.toHaveBeenCalled();
  });

  it("dispensada + outro sistema que já tem outra linha conectada: a resposta vale para a outra, e a do onboarding fica dispensada", async () => {
    banco.linhas.push(
      linha({}),
      linha({ id: OUTRA, nome: "Omie", sistema: "omie", origem: "studio", status: "conectada", webhook_endpoint_id: "ep-1" }),
    );
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); });
    await assentar();
    expect(banco.linhas[0]).toMatchObject({ nome: "Bling", sistema: "bling", status: "dispensada" });
    expect(banco.linhas[1]).toMatchObject({ nome: "Omie", status: "conectada", webhook_endpoint_id: "ep-1" });
    expect(escritas()).toHaveLength(0);
    expect(aviso).not.toHaveBeenCalled();
  });

  it("linha a_conectar aberta aqui + nova resposta: o convite volta a pendente", async () => {
    banco.linhas.push(linha({ status: "a_conectar" }));
    window.localStorage.setItem(`via:ferramenta:aberta:${ID}`, "1");
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    expect(result.current.registro?.convite).toBe("aberto");
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
    await assentar();
    expect(result.current).toMatchObject({ usa: true, nome: "Bling", id: ID });
    expect(result.current.registro?.convite).toBe("pendente");
  });

  it.each(["conectada", "conectando", "desconectada"])("linha do onboarding %s: a resposta sem nome ou com o mesmo sistema não muda nada", async (status) => {
    banco.linhas.push(linha({ status, webhook_endpoint_id: status === "conectada" ? "ep-1" : null }));
    // Outro sistema (o Omie) ganha uma linha própria: ver o achado 2, mais abaixo.
    for (const nome of [null, "Bling", "bling erp"]) {
      act(() => { guardarFerramenta(ORG, { usa: true, nome }); });
      await assentar();
    }
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ nome: "Bling", sistema: "bling", status });
    expect(escritas()).toHaveLength(0);
  });

  it("sem linha do onboarding e a outra linha do mesmo sistema dispensada: ela reabre (nenhuma linha onboarding nova)", async () => {
    banco.linhas.push(linha({ id: OUTRA, nome: "Bling ERP", origem: "conversa", status: "dispensada" }));
    window.localStorage.setItem(`via:ferramenta:aberta:${OUTRA}`, "1");
    const { result } = renderHook(() => useFerramentaDaOrg(ORG));
    await assentar();
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
    await assentar();
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ id: OUTRA, nome: "Bling ERP", origem: "conversa", status: "a_conectar" });
    expect(result.current).toMatchObject({ usa: true, id: OUTRA });
    expect(result.current.registro?.convite).toBe("pendente");
    expect(aviso).not.toHaveBeenCalled();
  });

  it("sem linha do onboarding, a outra linha achada pelo nome (fora do catálogo) e dispensada: ela reabre", async () => {
    banco.linhas.push(linha({ id: OUTRA, nome: "Gestor Pro", sistema: null, tipo: "outro", origem: "studio", status: "dispensada" }));
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "gestor  pro" }); });
    await assentar();
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ id: OUTRA, status: "a_conectar" });
  });

  it.each(["conectada", "conectando", "desconectada"])("sem linha do onboarding e a outra linha %s: não mexe", async (status) => {
    banco.linhas.push(linha({ id: OUTRA, nome: "Bling ERP", origem: "conversa", status, webhook_endpoint_id: status === "conectada" ? "ep-1" : null }));
    act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
    await assentar();
    expect(banco.linhas).toHaveLength(1);
    expect(banco.linhas[0]).toMatchObject({ id: OUTRA, status });
    expect(banco.chamadas.some((c) => c.op === "update")).toBe(false);
    expect(aviso).not.toHaveBeenCalled();
  });

  describe("situacaoDoSistema", () => {
    it("null sem org, sem carga, com erro, sem tabela ou sem linha", async () => {
      expect(situacaoDoSistema(null, "Bling")).toBeNull();
      expect(situacaoDoSistema(ORG, "Bling")).toBeNull();
      banco.linhas.push(linha({ status: "conectada", webhook_endpoint_id: "ep-1" }));
      // carregando
      renderHook(() => useSistemasDaOrg(ORG));
      expect(situacaoDoSistema(ORG, "Bling")).toBeNull();
      await assentar();
      expect(situacaoDoSistema(ORG, "Pipedrive")).toBeNull();

      reiniciarFerramentasDoBanco();
      banco.semTabela = true;
      renderHook(() => useSistemasDaOrg(ORG));
      await assentar();
      expect(situacaoDoSistema(ORG, "Bling")).toBeNull();

      reiniciarFerramentasDoBanco();
      banco.semTabela = false;
      banco.erroNaLeitura = { code: "08006", message: "rede caiu" };
      renderHook(() => useSistemasDaOrg(ORG));
      await assentar();
      expect(situacaoDoSistema(ORG, "Bling")).toBeNull();
    });

    it("por nome, pelo sistema do catálogo e, sem nome, a linha do onboarding", async () => {
      banco.linhas.push(
        linha({ nome: "Bling ERP", origem: "conversa", status: "conectando" }),
        linha({ id: OUTRA, nome: "Gestor Pro", sistema: null, tipo: "outro", origem: "onboarding", status: "desconectada" }),
        linha({ id: "00000000-0000-4000-8000-0000000000c1", nome: "Pipedrive", sistema: null, tipo: "crm", origem: "studio", status: "conectada", webhook_endpoint_id: "ep-1" }),
      );
      renderHook(() => useSistemasDaOrg(ORG));
      await assentar();
      expect(situacaoDoSistema(ORG, "bling erp")).toBe("conectando");
      expect(situacaoDoSistema(ORG, "Bling")).toBe("conectando");
      expect(situacaoDoSistema(ORG, "  PIPEDRIVE ")).toBe("conectada");
      expect(situacaoDoSistema(ORG, "gestor   pro")).toBe("desconectada");
      expect(situacaoDoSistema(ORG, "Omie")).toBeNull();
      expect(situacaoDoSistema(ORG, null)).toBe("desconectada");
      expect(situacaoDoSistema(ORG, "  ")).toBe("desconectada");
    });
  });
});

describe("revisão final: a resposta vale para a linha certa", () => {
  const ORG = "org-1";
  const ONB = "00000000-0000-4000-8000-0000000000a1";
  const OUTRA = "00000000-0000-4000-8000-0000000000b1";
  const linha = (campos: Record<string, unknown>) => ({
    id: ONB, org_id: ORG, nome: "Omie", tipo: "erp", sistema: "omie", origem: "onboarding", status: "a_conectar",
    webhook_endpoint_id: null, created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z", ...campos,
  });
  const bling = (campos: Record<string, unknown>) =>
    linha({ id: OUTRA, nome: "Bling", sistema: "bling", origem: "conversa", created_at: "2026-11-07T10:00:00.000Z", ...campos });
  const aberta = (id: string) => window.localStorage.getItem(`via:ferramenta:aberta:${id}`);
  const marcarAbertaAqui = (id: string) => window.localStorage.setItem(`via:ferramenta:aberta:${id}`, "1");
  const escritas = () => banco.chamadas.filter((c) => c.op === "update" || c.op === "insert");
  const onboarding = () => banco.linhas.filter((l) => l.origem === "onboarding");
  let aviso: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    window.localStorage.clear();
    aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  describe("achado 1: o sistema respondido já tem outra linha", () => {
    it.each(["conectada", "conectando", "desconectada"])(
      "caso A: onboarding dispensada sem nome + Bling %s por outra linha; “sim, o Bling” não reabre o convite sem nome",
      async (status) => {
        banco.linhas.push(
          linha({ nome: null, sistema: null, tipo: "outro", status: "dispensada" }),
          bling({ status, webhook_endpoint_id: status === "conectada" ? "ep-1" : null }),
        );
        const { result } = renderHook(() => useFerramentaDaOrg(ORG));
        await assentar();
        act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
        await assentar();
        expect(banco.linhas[0]).toMatchObject({ id: ONB, nome: null, status: "dispensada" });
        expect(banco.linhas[1]).toMatchObject({ id: OUTRA, status });
        expect(escritas()).toHaveLength(0);
        expect(result.current.usa).toBe(false);
        expect(aviso).not.toHaveBeenCalled();
      },
    );

    it("caso A com a outra linha dispensada: ela reabre (com o convite pendente), e a do onboarding fica dispensada", async () => {
      banco.linhas.push(linha({ nome: null, sistema: null, tipo: "outro", status: "dispensada" }), bling({ status: "dispensada" }));
      marcarAbertaAqui(OUTRA);
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
      await assentar();
      expect(banco.linhas[0]).toMatchObject({ id: ONB, nome: null, status: "dispensada" });
      expect(banco.linhas[1]).toMatchObject({ id: OUTRA, status: "a_conectar" });
      expect(result.current).toMatchObject({ usa: true, nome: "Bling", id: OUTRA });
      expect(result.current.registro?.convite).toBe("pendente");
      expect(aberta(OUTRA)).toBeNull();
    });

    it("caso B: onboarding a_conectar “Omie” aberto aqui + Bling conectado por outra linha; “Bling” não traz de volta o convite do Omie", async () => {
      banco.linhas.push(linha({}), bling({ status: "conectada", webhook_endpoint_id: "ep-1" }));
      marcarAbertaAqui(ONB);
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(result.current.registro?.convite).toBe("aberto");
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
      await assentar();
      expect(banco.linhas[0]).toMatchObject({ id: ONB, nome: "Omie", status: "a_conectar" });
      expect(aberta(ONB)).toBe("1");
      expect(result.current).toMatchObject({ usa: true, nome: "Omie", id: ONB });
      expect(result.current.registro?.convite).toBe("aberto");
      expect(escritas()).toHaveLength(0);
    });

    it("achado 9: a outra linha já a_conectar e aberta aqui: fica a_conectar e o convite dela volta a pendente", async () => {
      banco.linhas.push(bling({ status: "a_conectar" }));
      marcarAbertaAqui(OUTRA);
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(result.current.registro?.convite).toBe("aberto");
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
      await assentar();
      expect(banco.linhas).toHaveLength(1);
      expect(banco.linhas[0]).toMatchObject({ id: OUTRA, status: "a_conectar" });
      expect(aberta(OUTRA)).toBeNull();
      expect(result.current.registro?.convite).toBe("pendente");
      // Só a regravação de 1 vez por sessão tenta a linha do onboarding, e o 23505 a para.
      expect(banco.chamadas.some((c) => c.op === "update")).toBe(false);
    });

    it("23505 no rename é corrida (outra aba gravou o sistema no meio): vale a regra da outra linha, e a do onboarding fica", async () => {
      banco.linhas.push(linha({ nome: null, sistema: null, tipo: "outro", status: "dispensada" }));
      // Entre a busca e o UPDATE, outra aba grava o Omie, dispensado.
      banco.antesDaProximaEscrita = () => { banco.linhas.push(linha({ id: OUTRA, origem: "studio", status: "dispensada" })); };
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); });
      await assentar();
      expect(banco.linhas[0]).toMatchObject({ id: ONB, nome: null, status: "dispensada" });
      expect(banco.linhas[1]).toMatchObject({ id: OUTRA, nome: "Omie", status: "a_conectar" });
      expect(aviso).not.toHaveBeenCalled();
    });
  });

  describe("achado 2: a linha do onboarding já é da conversa de conexão", () => {
    it("outro sistema, ainda sem linha: nasce uma linha a_conectar de origem conversa, com o convite pendente, e nenhuma segunda linha onboarding", async () => {
      banco.linhas.push(linha({ nome: "Bling", sistema: "bling", status: "conectada", webhook_endpoint_id: "ep-1" }));
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(result.current.usa).toBe(false);
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); });
      await assentar();
      expect(banco.linhas).toHaveLength(2);
      expect(banco.linhas[0]).toMatchObject({ id: ONB, nome: "Bling", origem: "onboarding", status: "conectada" });
      expect(banco.linhas[1]).toMatchObject({ nome: "Omie", tipo: "erp", sistema: "omie", origem: "conversa", status: "a_conectar" });
      expect(onboarding()).toHaveLength(1);
      expect(result.current).toMatchObject({ usa: true, nome: "Omie", id: banco.linhas[1].id });
      expect(result.current.registro?.convite).toBe("pendente");
      expect(aviso).not.toHaveBeenCalled();
    });

    it("sem nome, ou o mesmo sistema da linha do onboarding: nada a gravar", async () => {
      banco.linhas.push(linha({ nome: "Bling", sistema: "bling", status: "desconectada" }));
      for (const nome of [null, "bling erp"]) {
        act(() => { guardarFerramenta(ORG, { usa: true, nome }); });
        await assentar();
      }
      expect(banco.linhas).toHaveLength(1);
      expect(escritas()).toHaveLength(0);
    });

    it("23505 no insert é corrida: a linha que outra aba gravou recebe a regra (dispensada reabre), sem linha nova", async () => {
      banco.linhas.push(linha({ nome: "Bling", sistema: "bling", status: "conectando" }));
      banco.antesDaProximaEscrita = () => { banco.linhas.push(linha({ id: OUTRA, origem: "studio", status: "dispensada" })); };
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); });
      await assentar();
      expect(banco.linhas).toHaveLength(2);
      expect(banco.linhas[1]).toMatchObject({ id: OUTRA, origem: "studio", status: "a_conectar" });
      expect(onboarding()).toHaveLength(1);
      expect(aviso).not.toHaveBeenCalled();
    });
  });

  describe("achado 4: o status mudou entre a leitura e o UPDATE", () => {
    it("a linha do onboarding dispensada virou conectando: nada grava, nada lança, a marca fica", async () => {
      banco.linhas.push(linha({ status: "dispensada" }));
      marcarAbertaAqui(ONB);
      banco.antesDaProximaEscrita = () => { banco.linhas[0].status = "conectando"; };
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Omie" }); });
      await assentar();
      expect(banco.linhas[0]).toMatchObject({ status: "conectando", nome: "Omie" });
      expect(banco.chamadas.find((c) => c.op === "update")).toMatchObject({ filtros: { id: ONB, status: "dispensada" } });
      expect(aberta(ONB)).toBe("1");
      expect(aviso).not.toHaveBeenCalled();
    });

    it("o rename da linha a_conectar com o status mudado no meio: o nome fica", async () => {
      banco.linhas.push(linha({}));
      banco.antesDaProximaEscrita = () => { banco.linhas[0].status = "conectando"; };
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Tiny" }); });
      await assentar();
      expect(banco.linhas[0]).toMatchObject({ status: "conectando", nome: "Omie", sistema: "omie" });
      expect(aviso).not.toHaveBeenCalled();
    });

    it("a outra linha dispensada virou conectando: ela não volta para a_conectar", async () => {
      banco.linhas.push(bling({ status: "dispensada" }));
      banco.antesDaProximaEscrita = () => { banco.linhas[0].status = "conectando"; };
      act(() => { guardarFerramenta(ORG, { usa: true, nome: "Bling" }); });
      await assentar();
      expect(banco.linhas[0]).toMatchObject({ id: OUTRA, status: "conectando" });
      expect(banco.chamadas.find((c) => c.op === "update")).toMatchObject({ filtros: { id: OUTRA, status: "dispensada" } });
      expect(aviso).not.toHaveBeenCalled();
    });
  });

  describe("achado 8: “não usamos”", () => {
    it("a linha do onboarding a_conectar passa a dispensada; o registro deste aparelho fica sem convite", async () => {
      banco.linhas.push(linha({}));
      const { result } = renderHook(() => useFerramentaDaOrg(ORG));
      await assentar();
      expect(result.current.usa).toBe(true);
      act(() => { guardarFerramenta(ORG, { usa: false, nome: null }); });
      expect(result.current.usa).toBe(false);
      await assentar();
      expect(banco.linhas[0]).toMatchObject({ id: ONB, status: "dispensada" });
      expect(banco.chamadas.find((c) => c.op === "update")).toMatchObject({ filtros: { id: ONB, status: "a_conectar" }, valores: { status: "dispensada" } });
      expect(result.current.usa).toBe(false);
      expect(lerFerramenta(ORG)).toMatchObject({ usa: false, convite: "dispensado" });
      expect(aviso).not.toHaveBeenCalled();
    });

    it.each(["conectando", "conectada", "desconectada", "dispensada"])("a linha do onboarding %s não muda", async (status) => {
      banco.linhas.push(linha({ status, webhook_endpoint_id: status === "conectada" ? "ep-1" : null }));
      act(() => { guardarFerramenta(ORG, { usa: false, nome: null }); });
      await assentar();
      expect(banco.linhas[0].status).toBe(status);
      expect(escritas()).toHaveLength(0);
    });

    it("as outras linhas a_conectar não mudam; sem linha do onboarding, nada grava", async () => {
      banco.linhas.push(bling({ status: "a_conectar" }));
      act(() => { guardarFerramenta(ORG, { usa: false, nome: null }); });
      await assentar();
      expect(banco.linhas[0].status).toBe("a_conectar");
      expect(escritas()).toHaveLength(0);
    });

    it("o status mudou no meio: nada grava, nada lança", async () => {
      banco.linhas.push(linha({}));
      banco.antesDaProximaEscrita = () => { banco.linhas[0].status = "conectando"; };
      act(() => { guardarFerramenta(ORG, { usa: false, nome: null }); });
      await assentar();
      expect(banco.linhas[0].status).toBe("conectando");
      expect(aviso).not.toHaveBeenCalled();
    });
  });

  it("mesmoSistema: pelo catálogo ou pelo nome normalizado; vazio nunca bate", () => {
    expect(mesmoSistema("bling erp", "Bling")).toBe(true);
    expect(mesmoSistema("  pipedrive ", "Pipedrive")).toBe(true);
    expect(mesmoSistema("Omie", "Bling")).toBe(false);
    expect(mesmoSistema("RD Station", "RD Station CRM")).toBe(false);
    expect(mesmoSistema(null, "Bling")).toBe(false);
    expect(mesmoSistema("  ", "  ")).toBe(false);
  });
});
