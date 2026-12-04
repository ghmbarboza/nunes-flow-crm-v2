import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Toaster, toast } from "@/components/ui/sonner";
import { bloco, lerCss } from "@/test/css";

// O jsdom não aplica o CSS: as regras do canto são lidas como texto (sem os comentários).
const assistente = lerCss("components/assistente/Assistente.module.css");
const convite = lerCss("components/assistente/ConviteDoCanto.module.css");
const chegada = lerCss("components/casca/Chegada.module.css");
const casca = lerCss("components/casca/Casca.module.css");
const tour = lerCss("components/casca/tour/Tour.module.css");

/** O trecho do celular (o 1º `@media (max-width: 899px)`). */
const celular = (css: string) => css.slice(css.indexOf("@media (max-width: 899px)"));
/** O valor de uma declaração do bloco, com os espaços juntados. */
const valor = (corpo: string, prop: string) => corpo.match(new RegExp(`[\\s{;]${prop}:\\s*([^;]+);`))?.[1].replace(/\s+/g, " ").trim();

describe("o botão da assistente mora embaixo, à direita", () => {
  it("o botão e o painel ficam em right 16 / bottom 16, sem left", () => {
    for (const sel of [".canto", ".painel"]) {
      const r = bloco(assistente, sel);
      expect(r).toMatch(/right: 16px;/);
      expect(r).toMatch(/bottom: 16px;/);
      expect(r).not.toMatch(/\bleft:/);
    }
    expect(bloco(celular(assistente), ".canto")).toMatch(/bottom: 100px;/);
  });

  it("o painel abre e fecha no círculo do botão, a partir da direita", () => {
    const quadros = (nome: string) => {
      const i = assistente.indexOf(`@keyframes ${nome} {`);
      if (i < 0) throw new Error(`sem @keyframes ${nome}`);
      return assistente.slice(i, assistente.indexOf("@keyframes", i + 1));
    };
    for (const nome of ["painel-abre", "painel-fecha"]) {
      expect(quadros(nome).match(/at calc\(100% - 26px\) calc\(100% - 26px\)/g)).toHaveLength(2);
    }
    for (const nome of ["painel-abre-celular", "painel-fecha-celular"]) {
      expect(quadros(nome).match(/at calc\(100% - 42px\) calc\(100% - 126px\)/g)).toHaveLength(2);
    }
  });

  it("o disco que abre e fecha o painel é o branco do próprio painel, não mais o navy do símbolo", () => {
    for (const nome of ["painel-abre", "painel-fecha", "painel-abre-celular", "painel-fecha-celular"]) {
      const i = assistente.indexOf(`@keyframes ${nome} {`);
      const quadros = assistente.slice(i, assistente.indexOf("@keyframes", i + 1));
      expect(quadros, nome).not.toMatch(/background|--via-tinta/);
    }
    expect(valor(bloco(assistente, ".painel"), "background")).toBe("var(--via-branco)");
  });

  it("o guia em vídeo sobe para cima do botão só enquanto o botão está na tela", () => {
    const seletor = ":global(body:has(#canto-assistente)) :global([data-acima-do-canto])";
    expect(bloco(assistente, seletor)).toMatch(/bottom: 80px;/);
    expect(bloco(celular(assistente), seletor)).toMatch(/bottom: 164px;/);
  });

  it("com o convite do canto na tela, o guia em vídeo espera (os dois disputariam o lugar)", () => {
    expect(bloco(assistente, ":global(body:has([data-convite-do-canto])) :global([data-acima-do-canto])")).toMatch(/display: none;/);
  });

  it("com o guia empilhado, o fim da tela e o foco ficam acima dos dois (132 px; no celular, 220)", () => {
    const comGuia = ":global(body:has(#canto-assistente):has([data-acima-do-canto]))";
    expect(bloco(casca, `${comGuia} .conteudo`)).toMatch(/padding-bottom: 132px;/);
    expect(bloco(casca, `${comGuia} .main`)).toMatch(/scroll-padding-bottom: 132px;/);
    expect(bloco(celular(casca), `${comGuia} .conteudo`)).toMatch(/padding-bottom: 220px;/);
  });

  it("no celular, o balão do tour começa na margem esquerda, longe do guia à direita", () => {
    expect(bloco(tour, ".noCelular")).toMatch(/left: var\(--balao-x-celular, -4px\);/);
  });

  it("o convite fica à esquerda do botão, com a setinha na borda direita", () => {
    expect(bloco(convite, ".convite")).toMatch(/right: 80px;/);
    expect(bloco(convite, ".convite")).not.toMatch(/\bleft:/);
    expect(bloco(convite, ".seta")).toMatch(/right: -6px;/);
    expect(bloco(celular(convite), ".convite")).toMatch(/right: 16px;/);
    expect(bloco(celular(convite), ".seta")).toMatch(/right: 20px;/);
  });

  it("o voo da conversa de conexão sai e volta pelo botão, com a conta do canto (sem cópia à esquerda)", () => {
    const conversa = readFileSync(resolve(__dirname, "../conexao/ConversaConexao.tsx"), "utf8");
    expect(conversa).toContain('import { pontoDoCanto } from "@/components/assistente/posicaoDoCanto";');
    expect(conversa).not.toMatch(/function pontoDoCanto/);
    expect(conversa.match(/pontoDoCanto\(\)/g)).toHaveLength(2);
  });

  it("a chegada abre a plataforma do círculo do canto direito", () => {
    expect(bloco(chegada, ".fechada")).toMatch(/circle\(30px at calc\(100% - 42px\) calc\(100dvh - 42px\)\)/);
    expect(bloco(chegada, ".abre")).toMatch(/circle\(160% at calc\(100% - 42px\) calc\(100dvh - 42px\)\)/);
  });

  it("o conteúdo guarda 84 px embaixo para o botão, e o menu não guarda mais", () => {
    // A regra de base (celular) e a do computador, que tira o topo e muda o respiro de cima.
    expect(casca.slice(casca.indexOf("\n.conteudo {"))).toMatch(/^\s*\.conteudo \{\s*width: 100%;\s*padding: 24px 32px 84px;/);
    expect(bloco(casca, ".casca .conteudo")).toMatch(/padding: 16px 40px 84px;/);
    expect(casca.slice(casca.indexOf("\n.main {"))).toMatch(/^\s*\.main \{[^}]*scroll-padding-bottom: 84px;/);
    expect(bloco(casca, ".lado")).toMatch(/padding: 16px 12px 12px;/);
  });

  it("as caixas de altura fixa (Conversas e E-mail) descontam os 84 px de baixo", () => {
    const fonte = (caminho: string) => readFileSync(resolve(__dirname, caminho), "utf8");
    // As duas telas usam a lista com detalhe: 16 + 40 + 24 + 84 (o botão) + 4 de folga = 10.5rem.
    expect(fonte("../whatsapp/Inbox.tsx")).toContain("<ListaEDetalhe");
    expect(fonte("../../pages/InboxPage.tsx")).toContain("<ListaEDetalhe");
    expect(fonte("../listas/ListaEDetalhe.module.css")).toContain(
      "height: var(--altura-da-area, calc(100dvh - var(--casca-topo, 0px) - 10.5rem));",
    );
  });

  it("no celular, a caixa de mensagem das Conversas guarda uma folga à direita para o Enviar sair de baixo do botão", () => {
    const painel = readFileSync(resolve(__dirname, "../whatsapp/MessagePanel.tsx"), "utf8");
    expect(painel).toMatch(/className="relative flex items-end gap-2 max-\[899px\]:pr-5" data-testid="inbox-caixa"/);
    // a janela de 24h fechada: o "Enviar template" ganha a mesma folga
    expect(painel).toMatch(/justify-between gap-3 rounded-lg px-3 py-2 max-\[899px\]:pr-5"\s+style=\{\{ background: "var\(--via-surface\)" \}\}\s+data-testid="inbox-janela-fechada"/);
  });
});

describe("o rosto no canto e no guia do tour", () => {
  const sombra = (css: string, seletor: string) => valor(bloco(css, seletor), "box-shadow");

  it("o canto: caixa de 52, fundo branco, anel branco de 2 px por sombra (não borda) e a sombra no próprio botão", () => {
    const canto = bloco(assistente, ".canto");
    expect(canto).toMatch(/width: 52px;/);
    expect(canto).toMatch(/height: 52px;/);
    expect(valor(canto, "border")).toBe("0");
    expect(valor(canto, "background")).toBe("var(--via-branco)");
    expect(sombra(assistente, ".canto")).toBe("0 0 0 2px var(--via-branco), var(--via-sombra-flutuante)");
  });

  it("o canto: o hover e o foco reforçam a sombra e repetem o anel branco; o foco soma o anel ciano; apertar não muda o tamanho", () => {
    const forte = sombra(assistente, ".canto:hover")!;
    expect(forte.startsWith("0 0 0 2px var(--via-branco), var(--via-sombra-flutuante), ")).toBe(true);
    // O --via-anel já começa pelo anel branco de 2 px: o foco é o hover com o ciano por fora.
    expect(sombra(assistente, ".canto:focus-visible")).toBe(forte.replace("0 0 0 2px var(--via-branco)", "var(--via-anel)"));
    const apertado = bloco(assistente, ".canto:active");
    expect(apertado).not.toMatch(/transform|scale|width|height/);
    expect(valor(apertado, "box-shadow")).toMatch(/^0 0 0 2px var\(--via-branco\), /);
  });

  it("o guia do tour: o mesmo fundo, o mesmo anel e a mesma sombra do canto, parado, no hover, apertado e no foco", () => {
    for (const estado of ["", ":hover", ":active", ":focus-visible"]) {
      expect(sombra(tour, `.ponto${estado}`), estado || "parado").toBe(sombra(assistente, `.canto${estado}`));
    }
    expect(valor(bloco(tour, ".ponto"), "background")).toBe("var(--via-branco)");
    expect(valor(bloco(tour, ".ponto"), "border-radius")).toBe("50%");
  });

  it("o canto e o guia: o contorno transparente fica só no foco (no alto contraste ele ganha a cor do sistema)", () => {
    for (const [css, seletor] of [[assistente, ".canto"], [tour, ".ponto"]]) {
      expect(valor(bloco(css, `${seletor}:focus-visible`), "outline"), seletor).toBe("2px solid transparent");
      // Parado, sem contorno: senão o botão ficaria sempre contornado e o foco não se distinguiria.
      expect(bloco(css, seletor), seletor).not.toMatch(/\boutline\b/);
    }
  });

  it("o ponto de novidade fica sobre o claro (o rosto e a página): o ciano forte, o de indicador sobre o branco", () => {
    expect(valor(bloco(assistente, ".cantoPonto"), "background")).toBe("var(--via-ciano-forte)");
  });

  it("o número do Seu dia, no lugar do ponto: navy com o texto branco (o ciano nunca é texto) e o mesmo anel branco", () => {
    const numero = bloco(assistente, ".cantoNumero");
    expect(valor(numero, "background")).toBe("var(--via-tinta)");
    expect(valor(numero, "color")).toBe("var(--via-tinta-inversa)");
    expect(numero).not.toMatch(/ciano/);
    expect(valor(numero, "box-shadow")).toBe(valor(bloco(assistente, ".cantoPonto"), "box-shadow"));
    expect(valor(numero, "position")).toBe("absolute");
    // Com o movimento reduzido, entra sem a mola, como o ponto.
    const reduzido = assistente.slice(assistente.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduzido).toMatch(/\.cantoPonto,\s*\.cantoNumero\s*\{/);
  });

  it("o número só entra com a mola quando o botão o marca (a primeira aparição da carga), não a cada volta do botão", () => {
    expect(bloco(assistente, ".cantoNumero")).not.toMatch(/animation/);
    expect(valor(bloco(assistente, ".cantoNumero[data-entra]"), "animation")).toBe("selo-entra 0.5s var(--via-ease-spring) backwards");
  });

  it("nada mira mais o quadrado do símbolo: o canto e o guia estilizam o próprio botão", () => {
    expect(assistente).not.toMatch(/\[data-estado\]/);
    expect(tour).not.toMatch(/\[data-estado\]/);
  });

  it("na marca de autor e na barra do show, o rosto ganha um anel fino em --via-linha (o fundo da foto some no branco)", () => {
    expect(valor(bloco(assistente, ".rostoNoBranco"), "box-shadow")).toBe("0 0 0 1px var(--via-linha)");
  });

  it("o canto, o painel, o guia e a Central de ajuda pegam o rosto direto do arquivo, nunca do índice da conversa (que traz a folha dela junto)", () => {
    const fonte = (caminho: string) => readFileSync(resolve(__dirname, caminho), "utf8");
    for (const arquivo of ["BotaoDoCanto.tsx", "AssistentePainel.tsx", "../casca/tour/TourDaPlataforma.tsx", "AssistenteCaixa.tsx"]) {
      expect(fonte(arquivo), arquivo).toContain('import { AvatarAssistente } from "@/components/conversa/AvatarAssistente";');
      expect(fonte(arquivo), arquivo).not.toMatch(/from "@\/components\/conversa"/);
    }
    // Nos lugares trocados, nenhum `Simbolo` sobrou (o voo continua com `useVooSimbolo` e `medirSimbolo`).
    for (const arquivo of ["BotaoDoCanto.tsx", "AssistentePainel.tsx", "../casca/tour/TourDaPlataforma.tsx", "../conexao/ConversaConexao.tsx", "../conversa/CabecalhoConversa.tsx"]) {
      expect(fonte(arquivo), arquivo).not.toMatch(/\bSimbolo\b/);
    }
  });
});

describe("os avisos", () => {
  it("aparecem no alto, no meio (embaixo à direita mora o botão da assistente)", async () => {
    render(<Toaster />);
    act(() => {
      toast("Salvo");
    });
    await screen.findByText("Salvo");
    const lista = document.querySelector("[data-sonner-toaster]");
    expect(lista).toHaveAttribute("data-y-position", "top");
    expect(lista).toHaveAttribute("data-x-position", "center");
  });
});
