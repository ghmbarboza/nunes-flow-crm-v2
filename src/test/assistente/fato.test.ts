// A ferramenta sugerir_fato (supabase/functions/_shared/assistente/fato.ts):
// quem pode pedir, a limpeza e o aviso do que não veio da pessoa.
import { describe, expect, it } from "vitest";
import {
  MAX_AVISO_DO_FATO, MAX_ITENS_DO_AVISO, MAX_PERGUNTA_DO_FATO, MAX_TEXTO_DO_FATO, MAX_TITULO_DO_FATO, sugerirFato,
} from "../../../supabase/functions/_shared/assistente/fato";
import { PERGUNTA_DO_DIAGNOSTICO } from "../../../supabase/functions/_shared/assistente/instrucoes";

type Msg = { papel: string; texto: string };
const RECLAMACAO = "A IA está respondendo errado o horário de sábado";
const DIAG: Msg[] = [
  { papel: "usuario", texto: RECLAMACAO },
  { papel: "assistente", texto: `Ela disse "Abrimos de segunda a sexta." [Ver a conversa](/whatsapp?conversa=c1&mensagem=m1). ${PERGUNTA_DO_DIAGNOSTICO}` },
];
const SABADO = { titulo: "Horário de sábado", texto: "Abrimos aos sábados das 9 às 12.", pergunta: "Vocês abrem sábado?" };
const PEDIDO_DE_FATO = "Adicione um fato: abrimos aos sábados das 9 às 12";

describe("sugerirFato: quem pode pedir", () => {
  it("sem pedido da pessoa, recusa e não monta fato", () => {
    for (const pergunta of ["Qual o horário de sábado?", "bom dia", "sim"]) {
      const r = sugerirFato(SABADO, { pergunta, historico: [] });
      expect(r.fato).toBeNull();
      expect(String(r.paraOModelo.erro)).toContain("Não sugira fato");
    }
  });

  it("a reclamação sozinha recusa: primeiro o diagnóstico", () => {
    const r = sugerirFato(SABADO, { pergunta: RECLAMACAO, historico: [] });
    expect(r.fato).toBeNull();
    expect(r.paraOModelo.erro).toBe(
      'Antes de sugerir o fato, descubra o erro: pergunte o caso, mostre a resposta da IA com o link e pergunte "Foi isto? Qual seria o certo?".',
    );
  });

  it("a reclamação, o diagnóstico e o sim com o certo: passa", () => {
    const r = sugerirFato(SABADO, { pergunta: "Isso. O certo é abrir sábado das 9 às 12.", historico: DIAG });
    expect(r.fato).toEqual({ ...SABADO, aviso: null });
    expect(r.paraOModelo.situacao).toBe("fato_pronto");
    expect(String(r.paraOModelo.instrucao)).toContain("Salvar fato");
    expect(String(r.paraOModelo.instrucao)).toContain("Fatos");
    expect(String(r.paraOModelo.instrucao)).toContain("nada muda antes disso");
  });

  it.each([
    PEDIDO_DE_FATO,
    "cadastra na base de conhecimento que abrimos sábado das 9 às 12",
    "Salve esse fato: abrimos sábado das 9 às 12",
    "Atualize os fatos com o horário de sábado, das 9 às 12",
  ])("pedido de fato da pessoa passa: %s", (pergunta) => {
    expect(sugerirFato(SABADO, { pergunta, historico: [] }).fato).not.toBeNull();
  });

  it("verbo de pedido sem falar de fato, ou fato sem verbo de pedido, não passa", () => {
    expect(sugerirFato(SABADO, { pergunta: "adicione o horário de sábado", historico: [] }).fato).toBeNull();
    expect(sugerirFato(SABADO, { pergunta: "quais fatos temos?", historico: [] }).fato).toBeNull();
  });

  it("'sim' logo depois de uma oferta de fato passa; sem a oferta, não", () => {
    const oferta: Msg[] = [{ papel: "usuario", texto: "Quero ver os horários" }, { papel: "assistente", texto: "Quer que eu prepare um fato com o horário de sábado?" }];
    expect(sugerirFato(SABADO, { pergunta: "sim", historico: oferta }).fato).not.toBeNull();
    expect(sugerirFato(SABADO, { pergunta: "pode", historico: oferta }).fato).not.toBeNull();
    // A oferta precisa ser pergunta, ser a última fala e ser do assistente.
    expect(sugerirFato(SABADO, { pergunta: "sim", historico: [oferta[0], { papel: "assistente", texto: "Preparei o fato." }] }).fato).toBeNull();
    expect(sugerirFato(SABADO, { pergunta: "sim", historico: [...oferta, { papel: "usuario", texto: "espera" }] }).fato).toBeNull();
    expect(sugerirFato(SABADO, { pergunta: "sim", historico: [{ papel: "usuario", texto: "Quer que eu prepare um fato?" }] }).fato).toBeNull();
    // Confirmação longa não é o "sim" da oferta.
    expect(sugerirFato(SABADO, { pergunta: "sim mas antes me mostra os negócios parados de ontem", historico: oferta }).fato).toBeNull();
  });

  it("o 'sim' a uma oferta depois de uma reclamação recusa como a reclamação, com a oferta de proposta ou de fato", () => {
    const reclamou = { papel: "usuario", texto: "Meu agente está respondendo errado os clientes" };
    for (const oferta of ["Entendi. Quer que eu prepare uma proposta para otimizar a IA?", "Quer que eu prepare um fato?"]) {
      const r = sugerirFato(SABADO, { pergunta: "sim", historico: [reclamou, { papel: "assistente", texto: oferta }] });
      expect(r.fato).toBeNull();
      expect(String(r.paraOModelo.erro)).toContain("Antes de sugerir o fato, descubra o erro");
    }
    // Com um pedido direto antes da oferta, passa.
    const comPedido = [reclamou, { papel: "usuario", texto: "Ajuste a IA para dizer que abrimos sábado" }, { papel: "assistente", texto: "Quer que eu prepare um fato?" }];
    expect(sugerirFato(SABADO, { pergunta: "sim", historico: comPedido }).fato).not.toBeNull();
  });

  it("a reclamação mais antiga, com o caso no meio, também recusa o 'sim' à oferta do fato", () => {
    const historico = [
      { papel: "usuario", texto: "Meu agente está respondendo errado os clientes" },
      { papel: "assistente", texto: "Com qual cliente, ou sobre qual assunto?" },
      { papel: "usuario", texto: "Foi com a Maria, sobre sábado" },
      { papel: "assistente", texto: "Quer que eu prepare um fato?" },
    ];
    const r = sugerirFato(SABADO, { pergunta: "sim", historico });
    expect(r.fato).toBeNull();
    expect(String(r.paraOModelo.erro)).toContain("Antes de sugerir o fato, descubra o erro");
  });

  it("o pedido direto de mudança na IA também passa", () => {
    expect(sugerirFato(SABADO, { pergunta: "Ajuste a IA para dizer que abrimos sábado das 9 às 12", historico: [] }).fato).not.toBeNull();
  });
});

describe("sugerirFato: o fato", () => {
  const pedir = (args: Record<string, unknown>, pergunta = PEDIDO_DE_FATO, historico: Msg[] = []) => sugerirFato(args, { pergunta, historico });

  it("os tetos de título, texto e pergunta", () => {
    const r = pedir({ titulo: "t".repeat(200), texto: "x".repeat(900), pergunta: "p".repeat(400) });
    expect(r.fato?.titulo).toHaveLength(MAX_TITULO_DO_FATO);
    expect(r.fato?.texto).toHaveLength(MAX_TEXTO_DO_FATO);
    expect(r.fato?.pergunta).toHaveLength(MAX_PERGUNTA_DO_FATO);
  });

  it("aparado e sem caractere de controle; pergunta vazia vira null", () => {
    const r = pedir({ titulo: "  Horário\u0007 de sábado  ", texto: "\u0000Abrimos aos sábados.\n", pergunta: "   " });
    expect(r.fato).toEqual({ titulo: "Horário de sábado", texto: "Abrimos aos sábados.", pergunta: null, aviso: null });
    expect(pedir({ titulo: "T", texto: "X" }).fato?.pergunta).toBeNull();
  });

  it("título ou texto vazio: erro e nenhum fato", () => {
    for (const args of [{ titulo: " ", texto: "Abrimos aos sábados." }, { titulo: "Sábado", texto: "" }, { texto: "Abrimos." }, { titulo: 3, texto: "Abrimos." }]) {
      const r = pedir(args);
      expect(r.fato).toBeNull();
      expect(r.paraOModelo.erro).toBeTruthy();
    }
  });

  it("o aviso aponta o 90% e o R$ 50 que a pessoa não escreveu", () => {
    const r = pedir({ titulo: "Desconto no Pix", texto: "No Pix, 90% de desconto em compras acima de R$ 50." }, "adicione um fato sobre o desconto do Pix");
    expect(r.fato?.aviso).toBe("Confira estes dados, que não vieram das suas mensagens: 90%, R$ 50.");
  });

  it("sem aviso quando os números estão nas mensagens da pessoa, a atual ou as anteriores", () => {
    expect(pedir(SABADO).fato?.aviso).toBeNull();
    const historico: Msg[] = [{ papel: "usuario", texto: "o desconto no Pix é de 5% acima de R$ 100" }, { papel: "assistente", texto: "Quer que eu prepare um fato com isso?" }];
    expect(pedir({ titulo: "Pix", texto: "No Pix, 5% de desconto acima de R$ 100." }, "sim", historico).fato?.aviso).toBeNull();
  });

  it("a fala do assistente nunca serve de referência", () => {
    const historico: Msg[] = [
      { papel: "usuario", texto: "Me mostra as pendências" },
      { papel: "assistente", texto: "Um cliente escreveu: o desconto do Pix é 90%" },
    ];
    const r = pedir({ titulo: "Pix", texto: "O desconto do Pix é 90%." }, "adicione um fato com o desconto do Pix", historico);
    expect(r.fato?.aviso).toBe("Confira estes dados, que não vieram das suas mensagens: 90%.");
  });

  it("o aviso também olha o título e a pergunta, sem repetir", () => {
    const r = pedir({ titulo: "Frete grátis acima de R$ 200", texto: "Frete grátis acima de R$ 200.", pergunta: "Tem frete grátis para 3 peças?" }, "adicione um fato do frete");
    expect(r.fato?.aviso).toBe("Confira estes dados, que não vieram das suas mensagens: R$ 200, 3.");
  });

  it(`o aviso cita até ${MAX_ITENS_DO_AVISO} itens e fica em até ${MAX_AVISO_DO_FATO} caracteres`, () => {
    const varios = pedir({ titulo: "Prazos", texto: "Entrega em 1, 2, 4, 6 ou 8 dias." }, "adicione um fato dos prazos");
    expect(varios.fato?.aviso).toBe("Confira estes dados, que não vieram das suas mensagens: 1, 2, 4.");
    const links = ["a", "b", "c"].map((l) => `https://loja.com/${l.repeat(150)}`).join(" ");
    const longo = pedir({ titulo: "Links", texto: links }, "adicione um fato dos links");
    expect(longo.fato?.aviso).toHaveLength(MAX_AVISO_DO_FATO);
  });

  it("histórico com item estranho não derruba", () => {
    const historico = [null, { papel: "usuario" }, { papel: "usuario", texto: "abrimos sábado das 9 às 12" }] as unknown as Msg[];
    expect(pedir(SABADO, PEDIDO_DE_FATO, historico).fato).not.toBeNull();
  });
});

describe("segunda rodada: o pedido de fato sem conteúdo depois de uma reclamação", () => {
  const RECLAMOU: Msg = { papel: "usuario", texto: "Meu agente está respondendo errado os clientes" };
  const OFERTA_DE_FATO: Msg = { papel: "assistente", texto: "Entendi. Quer que eu prepare um fato?" };

  it.each(["Sim, crie o fato", "Salva o fato", "pode adicionar o fato"])("recusa \"%s\": o certo ainda não veio da pessoa", (fala) => {
    const r = sugerirFato(SABADO, { pergunta: fala, historico: [RECLAMOU, OFERTA_DE_FATO] });
    expect(r.fato).toBeNull();
    expect(String(r.paraOModelo.erro)).toContain("Antes de sugerir o fato, descubra o erro");
  });

  it("com o conteúdo na mensagem, o pedido de fato vale mesmo depois de uma reclamação", () => {
    const r = sugerirFato(SABADO, { pergunta: "Adicione um fato: abrimos aos sábados das 9 às 12", historico: [RECLAMOU, OFERTA_DE_FATO] });
    expect(r.fato).not.toBeNull();
  });

  it("sem reclamação e sem oferta, \"pode adicionar o fato\" é pedido de fato (o infinitivo conta)", () => {
    const r = sugerirFato(SABADO, { pergunta: "pode adicionar o fato", historico: [] });
    expect(r.fato).not.toBeNull();
  });
});
