import { describe, expect, it } from "vitest";
import { MAX_CELULAS, diffDeLinhas, linhasMudadas, trechosDoDiff, type LinhaDoDiff } from "./diffDeLinhas";

const tipos = (d: ReturnType<typeof diffDeLinhas>) => d.map((l) => `${l.tipo === "igual" ? " " : l.tipo === "novo" ? "+" : "-"}${l.texto}`);

describe("diffDeLinhas", () => {
  it("textos iguais: tudo igual", () => {
    expect(tipos(diffDeLinhas("a\nb", "a\nb"))).toEqual([" a", " b"]);
  });

  it("marca o que saiu e o que entrou, na ordem", () => {
    expect(tipos(diffDeLinhas("a\nb\nc\nd", "a\nx\nc\nd\ne"))).toEqual([" a", "-b", "+x", " c", " d", "+e"]);
  });

  it("usa a maior subsequência comum, não só a presença da linha", () => {
    // Uma linha que só mudou de lugar aparece como removida e nova (o diff por conjunto não via).
    expect(tipos(diffDeLinhas("a\nb\nc", "c\na\nb"))).toEqual(["+c", " a", " b", "-c"]);
  });

  it("linhas repetidas contam cada uma", () => {
    expect(tipos(diffDeLinhas("x\nx", "x"))).toEqual([" x", "-x"]);
  });

  it("de vazio para texto e de texto para vazio", () => {
    expect(tipos(diffDeLinhas("", "a\nb"))).toEqual(["-", "+a", "+b"]);
    expect(tipos(diffDeLinhas("a", ""))).toEqual(["-a", "+"]);
  });

  it("\\r\\n conta como quebra de linha", () => {
    expect(tipos(diffDeLinhas("a\r\nb", "a\nb"))).toEqual([" a", " b"]);
  });

  it("prompt grande não trava: 1.500 linhas com mudanças espalhadas", () => {
    const antes = Array.from({ length: 1500 }, (_, i) => `linha ${i}`);
    const depois = antes.map((l, i) => (i % 100 === 0 ? `${l} mudou` : l));
    const inicio = performance.now();
    const d = diffDeLinhas(antes.join("\n"), depois.join("\n"));
    expect(performance.now() - inicio).toBeLessThan(2000);
    expect(d.filter((l) => l.tipo === "novo")).toHaveLength(15);
    expect(d.filter((l) => l.tipo === "removido")).toHaveLength(15);
    expect(d.filter((l) => l.tipo === "igual")).toHaveLength(1485);
  });

  it(`miolo diferente acima de ${MAX_CELULAS} células: sai inteiro como removido e novo, sem a tabela`, () => {
    // 2.100 x 2.100 linhas diferentes passam do teto; a linha comum no meio não é procurada.
    const antes = Array.from({ length: 2100 }, (_, i) => (i === 1000 ? "comum" : `antes ${i}`));
    const depois = Array.from({ length: 2100 }, (_, i) => (i === 1050 ? "comum" : `depois ${i}`));
    expect(antes.length * depois.length).toBeGreaterThan(MAX_CELULAS);
    const inicio = performance.now();
    const d = diffDeLinhas(["topo", ...antes, "fim"].join("\n"), ["topo", ...depois, "fim"].join("\n"));
    expect(performance.now() - inicio).toBeLessThan(1000);
    expect(d[0]).toEqual({ tipo: "igual", texto: "topo" });
    expect(d[d.length - 1]).toEqual({ tipo: "igual", texto: "fim" });
    const miolo = d.slice(1, -1);
    expect(miolo.slice(0, 2100).every((l) => l.tipo === "removido")).toBe(true);
    expect(miolo.slice(2100).every((l) => l.tipo === "novo")).toBe(true);
    expect(miolo.filter((l) => l.tipo === "igual")).toHaveLength(0);
  });

  it(`no teto (${MAX_CELULAS} células) ainda usa a tabela e acha a linha comum`, () => {
    const antes = Array.from({ length: 2000 }, (_, i) => (i === 1000 ? "comum" : `antes ${i}`));
    const depois = Array.from({ length: 2000 }, (_, i) => (i === 1050 ? "comum" : `depois ${i}`));
    const d = diffDeLinhas(antes.join("\n"), depois.join("\n"));
    expect(d.filter((l) => l.tipo === "igual")).toEqual([{ tipo: "igual", texto: "comum" }]);
  });
});

const igual = (texto: string): LinhaDoDiff => ({ tipo: "igual", texto });
const novo = (texto: string): LinhaDoDiff => ({ tipo: "novo", texto });
const removido = (texto: string): LinhaDoDiff => ({ tipo: "removido", texto });
const prompt = (n: number) => Array.from({ length: n }, (_, i) => `linha ${i + 1}`);

describe("trechosDoDiff", () => {
  it("sem mudança, devolve []", () => {
    expect(trechosDoDiff(diffDeLinhas("a\nb\nc", "a\nb\nc"))).toEqual([]);
    expect(trechosDoDiff([])).toEqual([]);
  });

  it("mudança no meio: pulo, igual, removido, novo, igual, pulo", () => {
    const antes = prompt(10);
    const depois = [...antes];
    depois[4] = "linha 5 nova";
    expect(trechosDoDiff(diffDeLinhas(antes.join("\n"), depois.join("\n")), 1)).toEqual([
      { tipo: "pulo", quantas: 3 },
      igual("linha 4"),
      removido("linha 5"),
      novo("linha 5 nova"),
      igual("linha 6"),
      { tipo: "pulo", quantas: 4 },
    ]);
  });

  it("mudança no começo e no fim: sem pulo do lado vazio", () => {
    const antes = prompt(6);
    const noComeco = trechosDoDiff(diffDeLinhas(antes.join("\n"), ["nova", ...antes.slice(1)].join("\n")));
    expect(noComeco).toEqual([removido("linha 1"), novo("nova"), igual("linha 2"), { tipo: "pulo", quantas: 4 }]);
    const noFim = trechosDoDiff(diffDeLinhas(antes.join("\n"), [...antes, "acrescentada"].join("\n")));
    expect(noFim).toEqual([{ tipo: "pulo", quantas: 5 }, igual("linha 6"), novo("acrescentada")]);
  });

  it("dois blocos com até 2 x contexto linhas iguais entre eles ficam juntos, sem pulo", () => {
    const linhas = [igual("a"), igual("b"), igual("c"), novo("x"), igual("d"), igual("e"), novo("y"), igual("f"), igual("g"), igual("h")];
    expect(trechosDoDiff(linhas, 1)).toEqual([
      { tipo: "pulo", quantas: 2 }, igual("c"), novo("x"), igual("d"), igual("e"), novo("y"), igual("f"), { tipo: "pulo", quantas: 2 },
    ]);
  });

  it("1 linha igual que sobraria aparece como ela mesma; 2 ou mais viram pulo", () => {
    const uma = [igual("a"), igual("b"), novo("x"), igual("c"), igual("d"), igual("e"), novo("y"), igual("f")];
    expect(trechosDoDiff(uma, 1)).toEqual([igual("a"), igual("b"), novo("x"), igual("c"), igual("d"), igual("e"), novo("y"), igual("f")]);
    const duas = [igual("a"), igual("b"), igual("c"), novo("x")];
    expect(trechosDoDiff(duas, 1)).toEqual([{ tipo: "pulo", quantas: 2 }, igual("c"), novo("x")]);
  });

  it("contexto 0: só as mudanças, com os pulos em volta", () => {
    const linhas = [igual("a"), igual("b"), removido("c"), novo("C"), igual("d"), igual("e"), igual("f")];
    expect(trechosDoDiff(linhas, 0)).toEqual([{ tipo: "pulo", quantas: 2 }, removido("c"), novo("C"), { tipo: "pulo", quantas: 3 }]);
  });

  it("o contexto padrão é 1", () => {
    const linhas = [igual("a"), igual("b"), igual("c"), novo("x"), igual("d"), igual("e"), igual("f")];
    expect(trechosDoDiff(linhas)).toEqual(trechosDoDiff(linhas, 1));
    expect(trechosDoDiff(linhas, 2)).toEqual([igual("a"), igual("b"), igual("c"), novo("x"), igual("d"), igual("e"), igual("f")]);
  });
});

describe("linhasMudadas", () => {
  it("sem mudança conta 0", () => {
    expect(linhasMudadas(diffDeLinhas("a\nb", "a\nb"))).toBe(0);
  });

  it("trocar 1 linha conta 1; acrescentar 3 conta 3", () => {
    expect(linhasMudadas(diffDeLinhas("a\nb\nc", "a\nB\nc"))).toBe(1);
    expect(linhasMudadas(diffDeLinhas("a\nb", "a\nx\ny\nz\nb"))).toBe(3);
  });

  it("soma o maior de cada bloco, separado por linhas iguais", () => {
    const linhas = [removido("a"), removido("b"), novo("A"), igual("m"), removido("c"), novo("C"), novo("D"), novo("E")];
    expect(linhasMudadas(linhas)).toBe(2 + 3);
    expect(linhasMudadas([removido("x"), removido("y")])).toBe(2);
  });
});
