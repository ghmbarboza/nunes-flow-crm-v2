import { describe, expect, it } from "vitest";
import { interpretarEscolha, numeroDaOpcao, reformulacaoDasOpcoes, separarLista, type Opcao } from "./interpretar";
import { OPCOES_DE_SETOR, PALAVRAS_DO_TOM } from "./roteiro";

const SIM_NAO: Opcao[] = [{ valor: "sim", rotulo: "Sim, configurar", palavras: ["configurar", "quero"] }, { valor: "nao", rotulo: "Agora não" }];
const TONS: Opcao[] = Object.entries(PALAVRAS_DO_TOM).map(([valor, palavras]) => ({ valor, rotulo: valor, palavras }));
const escolha = (opcoes: Opcao[], texto: string) => interpretarEscolha(texto, opcoes)?.valor ?? null;

describe("interpretar o que a pessoa escreveu", () => {
  it("número, ordinal e 'última' viram a opção da lista", () => {
    expect(numeroDaOpcao("2", 4)).toBe(2);
    expect(numeroDaOpcao("opção 3", 4)).toBe(3);
    expect(numeroDaOpcao("a 4.", 4)).toBe(4);
    expect(numeroDaOpcao("a segunda", 4)).toBe(2);
    expect(numeroDaOpcao("última", 4)).toBe(4);
    expect(numeroDaOpcao("7", 4)).toBeNull();
    expect(numeroDaOpcao("2 pessoas", 4)).toBeNull();
    expect(escolha(SIM_NAO, "2")).toBe("nao");
  });

  it("alternativas com descrição e sinônimos: 'meu número' e 'qr' caem na mesma opção, 'whatsapp' sozinho é ambíguo", () => {
    const canal: Opcao[] = [
      { valor: "evolution", rotulo: "WhatsApp com um número que já tenho", palavras: ["meu numero", "qr", "qr code", "evolution"] },
      { valor: "meta_official", rotulo: "WhatsApp Business API oficial", palavras: ["oficial", "api oficial", "meta"] },
      { valor: "zernio", rotulo: "Vários canais", palavras: ["zernio", "instagram", "telegram", "varios canais"] },
      { valor: "depois", rotulo: "Deixar para depois" },
    ];
    expect(escolha(canal, "com meu número")).toBe("evolution");
    expect(escolha(canal, "qr code")).toBe("evolution");
    expect(escolha(canal, "a api oficial")).toBe("meta_official");
    expect(escolha(canal, "instagram e whatsapp")).toBe("zernio");
    expect(escolha(canal, "deixa pra depois")).toBe("depois");
    expect(escolha(canal, "whatsapp")).toBeNull();
  });

  it("sim, não e depois com o vocabulário do dia a dia; 'não quero' é não mesmo tendo 'quero'", () => {
    expect(escolha(SIM_NAO, "sim")).toBe("sim");
    expect(escolha(SIM_NAO, "bora")).toBe("sim");
    expect(escolha(SIM_NAO, "quero configurar")).toBe("sim");
    expect(escolha(SIM_NAO, "agora não")).toBe("nao");
    expect(escolha(SIM_NAO, "não quero")).toBe("nao");
    expect(escolha(SIM_NAO, "n")).toBe("nao");
    expect(escolha(SIM_NAO, "talvez")).toBeNull();
  });

  it("tom: pelo nome do jeito, por um pedaço dele ou por como a pessoa descreve a equipe", () => {
    expect(escolha(TONS, "amigável")).toBe("amigavel");
    expect(escolha(TONS, "consult")).toBe("consultivo");
    expect(escolha(TONS, "mais formal")).toBe("profissional");
    expect(escolha(TONS, "a gente é bem informal e brinca com o cliente")).toBe("descontraido");
    expect(escolha(TONS, "somos bem informais e brincamos com o cliente")).toBe("descontraido");
    expect(escolha(TONS, "direto ao ponto, sem rodeios")).toBe("tecnico");
  });

  it("setor: a pessoa escreve do jeito dela e cai na categoria; o que não existe não é chutado", () => {
    expect(escolha(OPCOES_DE_SETOR, "clínica odontológica")).toBe("saude");
    expect(escolha(OPCOES_DE_SETOR, "imobiliária")).toBe("imobiliario");
    expect(escolha(OPCOES_DE_SETOR, "loja de roupas")).toBe("varejo");
    expect(escolha(OPCOES_DE_SETOR, "clínica de estética")).toBe("beleza");
    expect(escolha(OPCOES_DE_SETOR, "escritório de advocacia")).toBe("juridico");
    expect(escolha(OPCOES_DE_SETOR, "software para clínicas")).toBe("tecnologia");
    expect(escolha(OPCOES_DE_SETOR, "pet shop")).toBeNull();
  });

  it("empate no topo é ambiguidade, não chute; e a reformulação põe as alternativas na frase", () => {
    const opcoes: Opcao[] = [{ valor: "a", rotulo: "Manhã" }, { valor: "b", rotulo: "Manhã cedo" }];
    expect(interpretarEscolha("manhã", opcoes)?.valor).toBe("a");
    expect(interpretarEscolha("tarde", opcoes)).toBeNull();
    expect(interpretarEscolha("", opcoes)).toBeNull();
    expect(reformulacaoDasOpcoes([{ valor: "x", rotulo: "Empresas" }, { valor: "y", rotulo: "Pessoas" }, { valor: "z", rotulo: "Os dois" }])).toBe("empresas, pessoas ou os dois");
    expect(reformulacaoDasOpcoes([{ valor: "x", rotulo: "“Oi! Que bom falar com você.”", descricao: "Amigável" }, { valor: "y", rotulo: "Sempre" }])).toBe("amigável ou sempre");
  });

  it("lista escrita pela pessoa: vírgula, seta, quebra de linha e o 'e' do fim", () => {
    expect(separarLista("Contato, Orçamento, Proposta e Fechamento")).toEqual(["Contato", "Orçamento", "Proposta", "Fechamento"]);
    expect(separarLista("Lead > Demo > Fechamento")).toEqual(["Lead", "Demo", "Fechamento"]);
    expect(separarLista("1. Contato\n2. Visita\n3. Contrato")).toEqual(["Contato", "Visita", "Contrato"]);
    expect(separarLista("Visita e avaliação, Proposta")).toEqual(["Visita e avaliação", "Proposta"]);
    expect(separarLista("pode ser")).toEqual(["pode ser"]);
  });
});
