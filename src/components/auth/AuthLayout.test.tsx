import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { ReactElement } from "react";
import { act, fireEvent, render as renderBase, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CAMINHOS_VIA, LUGAR_VIA } from "@/components/via/simbolo";
import { AuthLayout } from "./AuthLayout";
import { TELA_LARGA } from "./FunilVivo";
import { clipSimbolo } from "./movimento";
import { esquecerEnvios } from "./confirmacao";
import { IDS_PALCO } from "./PalcoConta";

const primeiroAcesso = vi.hoisted(() => ({ valor: false }));
const auth = vi.hoisted(() => ({ signIn: vi.fn(), signUp: vi.fn() }));
const navigate = vi.hoisted(() => vi.fn());
const voo = vi.hoisted(() => ({
  ativo: false,
  pousar: vi.fn(),
  voar: vi.fn(() => Promise.resolve()),
  mudarEstado: vi.fn(),
  legenda: vi.fn(),
  soltar: vi.fn(),
}));

vi.mock("@/hooks/usePrimeiroAcesso", () => ({
  usePrimeiroAcesso: () => ({ primeiroAcesso: primeiroAcesso.valor, carregando: false }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
const resetPasswordForEmail = vi.hoisted(() => vi.fn(() => Promise.resolve({ error: null as null | { message: string } })));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { resetPasswordForEmail } },
}));
vi.mock("react-router-dom", async (original) => ({
  ...(await original<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));
const reenviar = vi.hoisted(() => vi.fn());
vi.mock("./confirmacao", async (original) => ({
  ...(await original<typeof import("./confirmacao")>()),
  reenviarConfirmacao: reenviar,
}));
vi.mock("@/components/via/simbolo", async (original) => ({
  ...(await original<typeof import("@/components/via/simbolo")>()),
  useVooSimbolo: () => voo,
}));

// O vitest não processa CSS: o módulo é lido como texto (sem os comentários).
const cssDoPalco = readFileSync(resolve(__dirname, "PalcoConta.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

let queryClient: QueryClient;

/** O cadastro marca o primeiro acesso como resolvido no cache do React Query. */
function render(ui: ReactElement) {
  return renderBase(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

const matchMediaOriginal = window.matchMedia;
const animateOriginal = Element.prototype.animate;

function simularMovimentoReduzido(reduzido: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: reduzido && query.includes("prefers-reduced-motion: reduce"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

/** Tela larga (1024 px para cima), sem movimento reduzido: o funil vivo aparece ao lado do cartão. */
function simularTelaLarga() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: query === TELA_LARGA,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

/** A largura da janela do teste, com quem pediu para ser avisado quando ela cruza os 1024 px. */
const largura = { larga: true, ouvintes: new Set<() => void>() };

/** Tela larga que pode virar estreita (e vice-versa) no meio do teste, avisando quem escuta. */
function simularLarguraQueMuda(larga: boolean) {
  largura.larga = larga;
  largura.ouvintes.clear();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      get matches() {
        return query === TELA_LARGA && largura.larga;
      },
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: (_: string, avisar: () => void) => {
        if (query === TELA_LARGA) largura.ouvintes.add(avisar);
      },
      removeEventListener: (_: string, avisar: () => void) => {
        largura.ouvintes.delete(avisar);
      },
      dispatchEvent: () => false,
    }),
  });
}

function cruzarOs1024(larga: boolean) {
  act(() => {
    largura.larga = larga;
    Array.from(largura.ouvintes).forEach((avisar) => avisar());
  });
}

/** Uma WAAPI parada: nenhuma animação termina sozinha (a passagem fica no meio até o teste mexer). */
function pararWaapi() {
  Element.prototype.animate = function animate() {
    const ouvintes: Record<string, Array<() => void>> = { finish: [], cancel: [] };
    let feita = false;
    return {
      addEventListener: (tipo: string, fn: () => void) => ouvintes[tipo]?.push(fn),
      cancel: () => {
        if (feita) return;
        feita = true;
        ouvintes.cancel.forEach((fn) => fn());
      },
    } as unknown as Animation;
  };
}

/** O que está dentro de cada `@media (min-width: 1024px) { ... }` do CSS (contando as chaves). */
function blocosDaTelaLarga(css: string): string[] {
  const abre = "@media (min-width: 1024px) {";
  const blocos: string[] = [];
  for (let i = css.indexOf(abre); i >= 0; i = css.indexOf(abre, i + 1)) {
    let j = i + abre.length;
    const inicio = j;
    for (let nivel = 1; nivel > 0 && j < css.length; j++) {
      if (css[j] === "{") nivel++;
      else if (css[j] === "}") nivel--;
    }
    blocos.push(css.slice(inicio, j - 1));
  }
  return blocos;
}

/** Caixas de mentira (o jsdom não tem layout): `left`, `top`, largura e altura. */
const caixa = (left: number, top: number, width: number, height: number) =>
  ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect;

interface AnimacaoPedida {
  alvo: Element;
  quadros: Keyframe[];
  opcoes: KeyframeAnimationOptions;
}

/** Anota cada animação pedida (o alvo, os quadros e as opções), por cima da WAAPI falsa. */
function anotarAnimacoes(): AnimacaoPedida[] {
  const pedidas: AnimacaoPedida[] = [];
  const animar = Element.prototype.animate;
  Element.prototype.animate = function animate(this: Element, quadros, opcoes) {
    pedidas.push({ alvo: this, quadros: quadros as Keyframe[], opcoes: opcoes as KeyframeAnimationOptions });
    return animar.call(this, quadros, opcoes);
  };
  return pedidas;
}

/** As fases do palco, na ordem em que aparecem no `data-fase` a partir de agora. */
function anotarFases(palco: HTMLElement): string[] {
  const fases: string[] = [];
  new MutationObserver(() => fases.push(palco.getAttribute("data-fase") ?? "")).observe(palco, {
    attributes: true,
    attributeFilter: ["data-fase"],
  });
  return fases;
}

/** Uma WAAPI falsa: cada animação termina no próximo tique (o jsdom não tem `animate`). */
function instalarWaapi() {
  Element.prototype.animate = function animate() {
    const ouvintes: Record<string, Array<() => void>> = { finish: [], cancel: [] };
    let feita = false;
    const animacao = {
      addEventListener: (tipo: string, fn: () => void) => ouvintes[tipo]?.push(fn),
      cancel: () => {
        if (feita) return;
        feita = true;
        ouvintes.cancel.forEach((fn) => fn());
      },
    };
    setTimeout(() => {
      if (feita) return;
      feita = true;
      ouvintes.finish.forEach((fn) => fn());
    }, 0);
    return animacao as unknown as Animation;
  };
}

function digitar(testId: string, valor: string) {
  fireEvent.change(screen.getByTestId(testId), { target: { value: valor } });
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  resetPasswordForEmail.mockClear();
  primeiroAcesso.valor = false;
  auth.signIn.mockReset();
  auth.signUp.mockReset();
  navigate.mockReset();
  voo.pousar.mockReset();
  voo.legenda.mockReset();
  reenviar.mockReset().mockResolvedValue({ ok: true });
  esquecerEnvios();
  simularMovimentoReduzido(false);
  instalarWaapi();
});

afterEach(() => {
  Object.defineProperty(window, "matchMedia", { writable: true, configurable: true, value: matchMediaOriginal });
  if (animateOriginal) Element.prototype.animate = animateOriginal;
  else delete (Element.prototype as { animate?: unknown }).animate;
});

describe("tela de /auth", () => {
  it("instância nova abre em Criar conta, como administrador", () => {
    primeiroAcesso.valor = true;
    render(<AuthLayout />);

    expect(screen.getByTestId("auth-palco")).toHaveAttribute("data-identidade", "via");
    expect(screen.getByTestId("auth-primeiro-acesso")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Crie a conta de administrador" })).toBeInTheDocument();
    expect(screen.getByTestId("auth-criar")).toHaveTextContent("Criar conta");
    expect(screen.getByTestId("auth-nome")).toBeInTheDocument();
  });

  it("o que acende no fim da saída é o VIA do kit, cheio e em ciano, no quadrado e no cartão", () => {
    render(<AuthLayout />);
    for (const id of ["palco-marca", "palco-marca-cartao"]) {
      const marca = screen.getByTestId(id);
      expect(marca).toHaveAttribute("viewBox", "0 0 100 100");
      const lugar = marca.querySelector(":scope > g");
      expect(lugar, id).toHaveAttribute("transform", LUGAR_VIA);
      expect([...marca.querySelectorAll("path")].map((p) => p.getAttribute("d")), id).toEqual([...CAMINHOS_VIA]);
    }
    // Cheio, sem traço: o mesmo desenho do carregando que assume.
    const blocos = (seletor: string) =>
      [...cssDoPalco.matchAll(new RegExp(`\\n\\${seletor} \\{([^}]*)\\}`, "g"))].map((m) => m[1]).join("\n");
    for (const seletor of [".marca", ".marcaCartao"]) {
      expect(blocos(seletor), seletor).toMatch(/fill: var\(--via-ciano\);/);
      expect(blocos(seletor), seletor).not.toMatch(/stroke-width|stroke: var/);
    }
  });

  it("em tela larga o funil vivo fica ao lado do palco, depois dele no documento; em tela estreita ele não é montado", () => {
    const { unmount } = render(<AuthLayout />);
    expect(screen.queryByTestId("auth-funil")).toBeNull();
    unmount();

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: (query: string) => ({
        matches: query === TELA_LARGA,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
    render(<AuthLayout />);
    const funil = screen.getByTestId("auth-funil");
    const palco = screen.getByTestId("auth-palco");
    // Irmãos, o palco antes: ele continua sendo o `main`, e a coreografia mede o centro dele.
    // O CSS é que põe o funil à esquerda.
    expect(funil.parentElement).toBe(palco.parentElement);
    expect(palco.compareDocumentPosition(funil) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(palco.tagName).toBe("MAIN");
    // O Tab chega ao formulário antes de chegar ao botão de pausar do funil.
    const pausar = screen.getByRole("button", { name: "Pausar animação" });
    expect(document.querySelector("#login-email")!.compareDocumentPosition(pausar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("auth-login")).toBeInTheDocument();
  });

  it("em tela larga o cartão já nasce aberto; a troca do primeiro acesso não mexe no foco, e a troca pedida depois leva o foco ao título", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: (query: string) => ({
        matches: query === TELA_LARGA,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
    const { rerender } = render(<AuthLayout />);
    const palco = screen.getByTestId("auth-palco");
    // A entrada curta: sem a coreografia da assistente, o cartão já está aberto na primeira pintura.
    expect(palco).toHaveAttribute("data-fase", "aberto");

    // A resposta do primeiro acesso chega logo depois, e Entrar vira Criar conta sozinho: a pessoa
    // não pediu a troca, então o foco não sai do lugar.
    primeiroAcesso.valor = true;
    rerender(
      <QueryClientProvider client={queryClient}>
        <AuthLayout />
      </QueryClientProvider>,
    );
    const titulo = screen.getByRole("heading", { name: "Crie a conta de administrador" });
    expect(document.activeElement).not.toBe(titulo);
    expect(palco).toHaveAttribute("data-fase", "aberto");

    // Passado o começo, a troca é da pessoa: o foco vai para o título novo, como em tela estreita.
    const agora = performance.now();
    const relogio = vi.spyOn(performance, "now").mockImplementation(() => agora + 5000);
    fireEvent.click(screen.getByTestId("auth-trocar-entrar"));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Entre na sua conta" }));
    relogio.mockRestore();
  });

  it("instância com gente continua no Entrar de sempre, e troca para Criar conta levando só o e-mail", () => {
    render(<AuthLayout />);

    expect(screen.getByTestId("auth-login")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Entre na sua conta" })).toBeInTheDocument();
    // Os e2e procuram o formulário de login por estas marcas.
    expect(document.querySelector(".auth-form-box.login #login-email")).not.toBeNull();
    expect(document.querySelector(".auth-form-box.login #login-password")).not.toBeNull();

    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "segredo1");
    fireEvent.click(screen.getByTestId("auth-trocar-criar"));

    expect(screen.getByRole("heading", { name: "Crie sua conta" })).toBeInTheDocument();
    expect(screen.getByTestId("auth-email")).toHaveValue("ana@empresa.com.br");
    expect(screen.getByTestId("auth-senha")).toHaveValue("");

    fireEvent.click(screen.getByTestId("auth-trocar-entrar"));
    expect(screen.getByRole("heading", { name: "Entre na sua conta" })).toBeInTheDocument();
  });

  it("a lista da senha aparece antes de digitar, logo sob o campo, e marca cada item a cada tecla", () => {
    primeiroAcesso.valor = true;
    render(<AuthLayout />);
    const lista = screen.getByTestId("auth-regras");
    const itens = () => within(lista).getAllByRole("listitem");
    const marcados = () => itens().filter((li) => li.hasAttribute("data-ok")).map((li) => li.getAttribute("data-regra"));

    // Antes de digitar: o título e os 5 itens, nenhum marcado, e o leitor de tela ouve "falta".
    expect(screen.getByText("A senha precisa ter")).toBeInTheDocument();
    expect(itens().map((li) => li.textContent)).toEqual([
      "8 caracteres ou mais, falta.",
      "letra maiúscula, falta.",
      "letra minúscula, falta.",
      "número, falta.",
      "símbolo, como ! @ # ?, falta.",
    ]);
    expect(marcados()).toEqual([]);
    // Logo depois do campo Senha e antes de "Confirme a senha".
    const senha = screen.getByTestId("auth-senha");
    expect(senha.compareDocumentPosition(lista) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(lista.compareDocumentPosition(screen.getByTestId("auth-confirmar")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Sem anúncio a cada tecla.
    expect(lista.closest("[aria-live]")).toBeNull();

    digitar("auth-senha", "abc");
    expect(marcados()).toEqual(["minuscula"]);
    digitar("auth-senha", "abc1");
    expect(marcados()).toEqual(["minuscula", "numero"]);
    digitar("auth-senha", "Segredo1!");
    expect(marcados()).toEqual(["tamanho", "maiuscula", "minuscula", "numero", "simbolo"]);
    expect(itens()[0]).toHaveTextContent("8 caracteres ou mais, feito");
  });

  it("Criar conta fica desligado com a senha fraca e liga com a forte; o Entrar não tem a lista", () => {
    primeiroAcesso.valor = true;
    render(<AuthLayout />);
    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    // 8 caracteres, mas sem maiúscula e sem símbolo: a senha antiga de 6 a 8 não passa mais.
    digitar("auth-senha", "segredo1");
    digitar("auth-confirmar", "segredo1");
    expect(screen.getByTestId("auth-criar")).toBeDisabled();
    fireEvent.click(screen.getByTestId("auth-criar"));
    expect(auth.signUp).not.toHaveBeenCalled();

    // A senha forte sem a confirmação ainda não liga.
    digitar("auth-confirmar", "");
    digitar("auth-senha", "Segredo1!");
    expect(screen.getByTestId("auth-criar")).toBeDisabled();
    digitar("auth-confirmar", "Segredo1!");
    expect(screen.getByTestId("auth-criar")).toBeEnabled();

    fireEvent.click(screen.getByTestId("auth-trocar-entrar"));
    expect(screen.queryByTestId("auth-regras")).toBeNull();
  });

  it("Entrar com a senha errada mostra o aviso com o remédio e o disco treme", async () => {
    auth.signIn.mockResolvedValue({ error: "Invalid login credentials" });
    render(<AuthLayout />);

    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "errada");
    fireEvent.click(screen.getByTestId("auth-entrar"));

    expect(await screen.findByText("E-mail ou senha não conferem. Confira os dois e tente de novo.")).toBeInTheDocument();
    expect(screen.getByTestId("auth-senha")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("auth-palco")).toHaveAttribute("data-tremor");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("com movimento reduzido, a senha errada só mostra o aviso", async () => {
    simularMovimentoReduzido(true);
    auth.signIn.mockResolvedValue({ error: "Invalid login credentials" });
    render(<AuthLayout />);

    expect(screen.getByTestId("auth-palco")).toHaveAttribute("data-fase", "aberto");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "errada");
    fireEvent.click(screen.getByTestId("auth-entrar"));

    expect(await screen.findByText("E-mail ou senha não conferem. Confira os dois e tente de novo.")).toBeInTheDocument();
    expect(screen.getByTestId("auth-palco")).not.toHaveAttribute("data-tremor");
  });

  it("Entrar aprovado faz a passagem sem voo e vai para / (a tela inicial do modelo)", async () => {
    auth.signIn.mockResolvedValue({ isApproved: true, isActive: true });
    const segurar = vi.fn();
    const animacoes = anotarAnimacoes();
    render(<AuthLayout aoSegurar={segurar} />);
    const fases = anotarFases(screen.getByTestId("auth-palco"));

    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "segredo1");
    fireEvent.click(screen.getByTestId("auth-entrar"));

    expect(segurar).toHaveBeenCalledWith(true);
    expect(await screen.findByTestId("auth-carregando-simbolo")).toBeInTheDocument();
    expect(voo.pousar).not.toHaveBeenCalled();
    // Em tela estreita a saída é a de sempre: o cartão fecha no olho e o quadrado da assistente se
    // contrai no símbolo. (Antes dela, o envio corta a entrada, que ainda estava tocando.)
    expect(fases).toEqual(["aberto", "passagem", "absorvido", "fim"]);
    expect(animacoes.some((a) => a.alvo === document.getElementById(IDS_PALCO.disco))).toBe(true);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/", { replace: true }), { timeout: 2000 });
  });

  it("em tela larga, Entrar aprovado fecha o funil, leva o cartão para o meio da tela e termina no carregando, sem o quadrado da assistente", async () => {
    simularTelaLarga();
    auth.signIn.mockResolvedValue({ isApproved: true, isActive: true });
    // Sem quadros de animação: o fluxo do funil não anda no meio do teste (o fechar dele tem teste próprio).
    const quadros = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    try {
      const animacoes = anotarAnimacoes();
      render(<AuthLayout />);
      const palco = screen.getByTestId("auth-palco");
      const funil = screen.getByTestId("auth-funil");
      const fases = anotarFases(palco);
      // As caixas de uma janela de 1440 x 768 (o jsdom não tem layout): a tela inteira, a coluna do
      // cartão (o `main`) e o cartão nela. Já no meio, o cartão é medido de novo, com o deslize.
      const cartao = document.getElementById(IDS_PALCO.cartao) as HTMLElement;
      const sombra = cartao.parentElement as HTMLElement;
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        if (this === palco.parentElement) return caixa(0, 0, 1425, 768);
        if (this === palco) return caixa(966, 0, 456, 768);
        if (this === sombra) return caixa(990, 190, 424, 520);
        if (this === cartao) return caixa(500.5, 124, 424, 520);
        return caixa(0, 0, 0, 0);
      });

      digitar("auth-email", "ana@empresa.com.br");
      digitar("auth-senha", "segredo1");
      fireEvent.click(screen.getByTestId("auth-entrar"));

      const carregando = await screen.findByTestId("auth-carregando-simbolo");
      // O funil fechou: os textos saem pelo `data-fechando`, e o botão dele sai do Tab.
      expect(funil).toHaveAttribute("data-fechando");
      expect(within(funil).getByRole("button")).toBeDisabled();
      // O cartão (com a moldura) andou até o meio da tela inteira (712,5 de 1425), e não só da coluna
      // dele, depois de o funil começar a fechar. Na altura, até o meio da janela (384 de 768).
      const desliza = animacoes.find((a) => a.alvo === sombra && String(a.quadros[1]?.transform).startsWith("translate("));
      expect(desliza?.quadros[1]?.transform).toBe("translate(-489.5px, -66.0px)");
      expect(desliza?.opcoes).toMatchObject({ delay: 440, fill: "forwards" });
      // E o carregando nasce no centro do cartão já no meio.
      expect(carregando.style.left).toBe("712.5px");
      expect(carregando.style.top).toBe("384px");
      // Lá, ele encolhe até o símbolo de 96 px, e o V do símbolo acende em cima do navy.
      const encolhe = animacoes.find((a) => a.alvo === cartao && a.quadros[1]?.clipPath !== undefined);
      expect(encolhe?.quadros[1]?.clipPath).toBe(clipSimbolo({ width: cartao.offsetWidth, height: cartao.offsetHeight }, 96));
      expect(animacoes.indexOf(encolhe as AnimacaoPedida)).toBeGreaterThan(animacoes.indexOf(desliza as AnimacaoPedida));
      expect(animacoes.some((a) => a.alvo === cartao.querySelector("svg[aria-hidden='true']:last-child") && a.quadros.at(-1)?.opacity === 1)).toBe(true);
      // Da passagem direto para o fim: o quadrado cinza da assistente não entra em cena.
      expect(fases).toEqual(["passagem", "fim"]);
      expect(animacoes.some((a) => a.alvo === document.getElementById(IDS_PALCO.disco))).toBe(false);
      expect(voo.pousar).not.toHaveBeenCalled();
      await waitFor(() => expect(navigate).toHaveBeenCalledWith("/", { replace: true }), { timeout: 2000 });
    } finally {
      quadros.mockRestore();
    }
  });

  it("se a tela cruza os 1024 px no meio da saída, a saída termina na hora, com o carregando no meio, nos dois sentidos", async () => {
    auth.signIn.mockResolvedValue({ isApproved: true, isActive: true });
    const quadros = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    try {
      for (const comecaLarga of [true, false]) {
        simularLarguraQueMuda(comecaLarga);
        const { unmount } = render(<AuthLayout />);
        const palco = screen.getByTestId("auth-palco");
        // As animações param no meio: sem a tela cruzar os 1024 px, a saída não acabaria.
        pararWaapi();
        const fases = anotarFases(palco);
        digitar("auth-email", "ana@empresa.com.br");
        digitar("auth-senha", "segredo1");
        fireEvent.click(screen.getByTestId("auth-entrar"));
        await waitFor(() => expect(palco).toHaveAttribute("data-fase", "passagem"), { timeout: 2000 });

        // A janela muda de tamanho (ou o tablet vira) no meio: cada caminho foi medido para a sua
        // largura, e a saída termina ali, com o carregando no meio da janela (no jsdom, 1024 x 768).
        cruzarOs1024(!comecaLarga);
        const carregando = await screen.findByTestId("auth-carregando-simbolo");
        expect(carregando.style.left).toBe(`${window.innerWidth / 2}px`);
        expect(carregando.style.top).toBe(`${window.innerHeight / 2}px`);
        // (Em tela estreita, o envio corta antes a entrada que ainda tocava: o `aberto`.)
        expect(fases.filter((f) => f !== "aberto")).toEqual(["passagem", "fim"]);
        await waitFor(() => expect(navigate).toHaveBeenCalledWith("/", { replace: true }), { timeout: 2000 });
        unmount();
        navigate.mockReset();
        instalarWaapi();
      }
      // No fim, só o carregando: o funil, se montou de novo (estreita para larga), não aparece.
      expect(cssDoPalco).toMatch(/\.cena\[data-fase='fim'\] \+ aside \{\s*visibility: hidden;/);
    } finally {
      quadros.mockRestore();
    }
  });

  it("em tela larga, Criar conta aprovada pousa o símbolo no meio da tela, com a legenda, e vai para /setup", async () => {
    simularTelaLarga();
    auth.signUp.mockResolvedValue({ pending: true, isApproved: true });
    primeiroAcesso.valor = true;
    const quadros = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    try {
      render(<AuthLayout />);
      const fases = anotarFases(screen.getByTestId("auth-palco"));

      digitar("auth-nome", "Ana Souza");
      digitar("auth-email", "ana@empresa.com.br");
      digitar("auth-senha", "Segredo1!");
      digitar("auth-confirmar", "Segredo1!");
      fireEvent.click(screen.getByTestId("auth-criar"));

      await waitFor(
        () =>
          expect(voo.pousar).toHaveBeenCalledWith({ x: window.innerWidth / 2, y: window.innerHeight / 2, tamanho: 96 }, "carregando", {
            metamorfose: true,
          }),
        { timeout: 2000 },
      );
      expect(voo.legenda).toHaveBeenCalledWith({ titulo: "Preparando o seu espaço", detalhe: "Conta de Ana criada" });
      expect(screen.getByTestId("auth-funil")).toHaveAttribute("data-fechando");
      expect(fases).toEqual(["passagem", "fim"]);
      // A legenda aparece sobre o fundo azul da tela larga: com as tintas claras do palco, e não o
      // navy. Só em tela larga: no celular o fundo é claro, e a legenda continua navy.
      const larga = blocosDaTelaLarga(cssDoPalco);
      const claro = (cor: string, parte: string) =>
        new RegExp(`:global\\(html\\):has\\(\\.cena\\[data-testid\\]\\) :global\\(\\[data-voo-legenda\\]\\) ${parte} \\{\\s*color: var\\(${cor}\\);`);
      expect(larga.some((bloco) => claro("--via-palco-tinta", "b").test(bloco))).toBe(true);
      expect(larga.some((bloco) => claro("--via-palco-tinta-2", "span").test(bloco))).toBe(true);
      const foraDaTelaLarga = larga.reduce((css, bloco) => css.replace(bloco, ""), cssDoPalco);
      expect(foraDaTelaLarga).not.toContain("data-voo-legenda");
      await waitFor(() => expect(navigate).toHaveBeenCalledWith("/setup", { replace: true }), { timeout: 2000 });
    } finally {
      quadros.mockRestore();
    }
  });

  it("Entrar aprovado com movimento reduzido vai direto para /, sem passagem", async () => {
    simularMovimentoReduzido(true);
    auth.signIn.mockResolvedValue({ isApproved: true, isActive: true });
    render(<AuthLayout />);

    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "segredo1");
    fireEvent.click(screen.getByTestId("auth-entrar"));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/", { replace: true }));
    expect(navigate).not.toHaveBeenCalledWith("/dashboard", expect.anything());
  });

  it("Entrar pendente vai para /pending-approval sem passagem", async () => {
    auth.signIn.mockResolvedValue({ isApproved: false, isActive: true });
    render(<AuthLayout />);

    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "segredo1");
    fireEvent.click(screen.getByTestId("auth-entrar"));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/pending-approval", { replace: true }));
    expect(screen.getByTestId("auth-palco")).not.toHaveAttribute("data-fase", "fim");
  });

  it("Criar conta aprovada pousa o símbolo com a legenda e vai para /setup", async () => {
    auth.signUp.mockResolvedValue({ pending: true, isApproved: true });
    primeiroAcesso.valor = true;
    render(<AuthLayout />);

    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo1!");
    fireEvent.click(screen.getByTestId("auth-criar"));

    await waitFor(() => expect(auth.signUp).toHaveBeenCalledWith("Ana Souza", "ana@empresa.com.br", "Segredo1!"));
    await waitFor(
      () =>
        expect(voo.pousar).toHaveBeenCalledWith(expect.objectContaining({ tamanho: 96 }), "carregando", {
          metamorfose: true,
        }),
      { timeout: 2000 },
    );
    expect(voo.legenda).toHaveBeenCalledWith({ titulo: "Preparando o seu espaço", detalhe: "Conta de Ana criada" });
    expect(navigate).not.toHaveBeenCalled();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/setup", { replace: true }), { timeout: 2000 });
    expect(screen.getByTestId("auth-palco")).toHaveAttribute("data-fase", "fim");
  });

  it("Criar conta com movimento reduzido vai direto para /setup, sem voo", async () => {
    simularMovimentoReduzido(true);
    auth.signUp.mockResolvedValue({ pending: true, isApproved: true });
    primeiroAcesso.valor = true;
    render(<AuthLayout />);

    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo1!");
    fireEvent.click(screen.getByTestId("auth-criar"));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/setup", { replace: true }));
    expect(voo.pousar).not.toHaveBeenCalled();
  });

  it("Criar conta pendente de aprovação vai para /pending-approval", async () => {
    auth.signUp.mockResolvedValue({ pending: true, isApproved: false });
    primeiroAcesso.valor = true;
    render(<AuthLayout />);

    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo1!");
    fireEvent.click(screen.getByTestId("auth-criar"));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/pending-approval", { replace: true }));
    expect(voo.pousar).not.toHaveBeenCalled();
  });

  it("Criar conta que precisa de confirmação mostra 'Confira seu e-mail'", async () => {
    auth.signUp.mockResolvedValue({ pending: true, isApproved: undefined });
    const segurar = vi.fn();
    primeiroAcesso.valor = true;
    render(<AuthLayout aoSegurar={segurar} />);

    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo1!");
    fireEvent.click(screen.getByTestId("auth-criar"));

    expect(await screen.findByRole("heading", { name: "Confira seu e-mail" })).toBeInTheDocument();
    expect(segurar).toHaveBeenLastCalledWith(false);
    expect(navigate).not.toHaveBeenCalled();
    // Sem saber a aprovação, o cartão não fala do admin.
    expect(screen.queryByText("Confirme o e-mail. Depois, um administrador libera a sua entrada.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("auth-ir-entrar"));
    expect(screen.getByTestId("auth-email")).toHaveValue("ana@empresa.com.br");
  });

  it("do Criar conta para o Entrar logo depois: o link que acabou de sair não sai de novo", async () => {
    auth.signUp.mockResolvedValue({ pending: true, isApproved: undefined, confirmarEmail: true });
    auth.signIn.mockResolvedValue({ emailNaoConfirmado: true });
    primeiroAcesso.valor = true;
    render(<AuthLayout />);

    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo1!");
    fireEvent.click(screen.getByTestId("auth-criar"));
    await screen.findByRole("heading", { name: "Confira seu e-mail" });
    fireEvent.click(screen.getByTestId("auth-ir-entrar"));

    digitar("auth-senha", "segredo1");
    await act(async () => {
      fireEvent.click(screen.getByTestId("auth-entrar"));
    });
    expect(await screen.findByRole("heading", { name: "Confira seu e-mail" })).toBeInTheDocument();
    expect(reenviar).not.toHaveBeenCalled();
    expect(screen.getByTestId("auth-confira-email")).toHaveTextContent("há pouco");
  });

  it("conta sem sessão e já aprovada: mostra 'Confira seu e-mail' (antes ia para /setup sem sessão)", async () => {
    auth.signUp.mockResolvedValue({ pending: true, isApproved: true, confirmarEmail: true });
    primeiroAcesso.valor = true;
    render(<AuthLayout />);

    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo1!");
    fireEvent.click(screen.getByTestId("auth-criar"));

    expect(await screen.findByRole("heading", { name: "Confira seu e-mail" })).toBeInTheDocument();
    expect(screen.queryByText("Confirme o e-mail. Depois, um administrador libera a sua entrada.")).not.toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("conta sem sessão que também espera o admin: o cartão diz os dois passos e não vai para a espera", async () => {
    auth.signUp.mockResolvedValue({ pending: true, isApproved: false, confirmarEmail: true });
    primeiroAcesso.valor = true;
    render(<AuthLayout />);

    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo1!");
    fireEvent.click(screen.getByTestId("auth-criar"));

    expect(await screen.findByRole("heading", { name: "Confira seu e-mail" })).toBeInTheDocument();
    expect(screen.getByText("Confirme o e-mail. Depois, um administrador libera a sua entrada.")).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("senhas diferentes no Criar conta param no campo de confirmação", async () => {
    primeiroAcesso.valor = true;
    render(<AuthLayout />);

    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo2!");
    await act(async () => {
      fireEvent.click(screen.getByTestId("auth-criar"));
    });

    expect(screen.getByText("As senhas não são iguais. Digite a mesma senha nos dois campos.")).toBeInTheDocument();
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("Entrar com erro solta o /auth (aoSegurar(false)) depois de segurar", async () => {
    auth.signIn.mockResolvedValue({ error: "Invalid login credentials" });
    const segurar = vi.fn();
    render(<AuthLayout aoSegurar={segurar} />);

    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "errada");
    fireEvent.click(screen.getByTestId("auth-entrar"));

    await waitFor(() => expect(segurar).toHaveBeenLastCalledWith(false));
    expect(segurar.mock.calls.map((c) => c[0])).toEqual([true, false]);
    // O foco volta para a senha (e o tempo do foco não vaza para o próximo teste).
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("auth-senha")));
  });

  it("Entrar com a conta desativada diz o remédio", async () => {
    auth.signIn.mockResolvedValue({ error: "Sua conta foi desativada." });
    render(<AuthLayout />);

    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "segredo1");
    fireEvent.click(screen.getByTestId("auth-entrar"));

    expect(
      await screen.findByText("Sua conta foi desativada. Fale com quem administra o Flow CRM."),
    ).toBeInTheDocument();
  });

  it("Esqueceu a senha? manda o link com o redirectTo da senha nova e anuncia o envio", async () => {
    render(<AuthLayout />);

    digitar("auth-email", "  ana@empresa.com.br ");
    const esqueci = screen.getByTestId("auth-esqueci");
    esqueci.focus();
    fireEvent.click(esqueci);

    await waitFor(() =>
      expect(resetPasswordForEmail).toHaveBeenCalledWith("ana@empresa.com.br", {
        redirectTo: `${window.location.origin}/auth/reset-password`,
      }),
    );
    const anuncio = "Enviamos um link para ana@empresa.com.br. Abra o link para criar uma senha nova.";
    await waitFor(() => expect(screen.getAllByRole("status").some((r) => r.textContent === anuncio)).toBe(true));
    // O botão nunca fica `disabled` por causa do envio: o foco continua nele.
    expect(esqueci).not.toBeDisabled();
    expect(document.activeElement).toBe(esqueci);
  });

  it("Esqueceu a senha? sem e-mail pede o e-mail e não manda nada", async () => {
    render(<AuthLayout />);
    fireEvent.click(screen.getByTestId("auth-esqueci"));
    expect(await screen.findByText("Escreva o seu e-mail aqui para receber o link de senha nova.")).toBeInTheDocument();
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("Esqueceu a senha? vem depois do campo de senha na ordem do Tab", () => {
    render(<AuthLayout />);
    const senha = screen.getByTestId("auth-senha");
    const esqueci = screen.getByTestId("auth-esqueci");
    const email = screen.getByTestId("auth-email");
    expect(email.compareDocumentPosition(senha) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(senha.compareDocumentPosition(esqueci) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a lista da senha descreve o campo para o leitor de tela, junto com o erro do servidor", async () => {
    primeiroAcesso.valor = true;
    // A cópia pediu mais que 8 no painel: o número vem do servidor.
    auth.signUp.mockResolvedValue({ error: "Password should be at least 12 characters." });
    render(<AuthLayout />);

    const senha = screen.getByTestId("auth-senha");
    // O campo é descrito pelo bloco inteiro: o título "A senha precisa ter" e os itens, cada um com ponto.
    const lista = screen.getByTestId("auth-regras-descricao");
    expect(lista.id).toBeTruthy();
    expect(senha.getAttribute("aria-describedby")?.split(" ")).toEqual([lista.id]);
    expect(lista.textContent).toMatch(/^A senha precisa ter8 caracteres ou mais, falta\.letra maiúscula, falta\./);

    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo1!");
    fireEvent.click(screen.getByTestId("auth-criar"));

    expect(await screen.findByText("A senha precisa de pelo menos 12 caracteres.")).toBeInTheDocument();
    expect(senha).toHaveAttribute("aria-invalid", "true");
    const ids = senha.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(ids).toContain("su-pass-erro");
    expect(ids).toContain(lista.id);
    // Espera o foco voltar à senha: o tempo do foco não vaza para depois do teste.
    await waitFor(() => expect(document.activeElement).toBe(senha));
  });

  it("Criar conta manda o nome e o e-mail aparados e marca o primeiro acesso como resolvido", async () => {
    auth.signUp.mockResolvedValue({ pending: true, isApproved: false });
    primeiroAcesso.valor = true;
    queryClient.setQueryData(["primeiro-acesso"], true);
    render(<AuthLayout />);

    digitar("auth-nome", "  Ana Souza ");
    digitar("auth-email", "ana@empresa.com.br  ");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo1!");
    fireEvent.click(screen.getByTestId("auth-criar"));

    await waitFor(() => expect(auth.signUp).toHaveBeenCalledWith("Ana Souza", "ana@empresa.com.br", "Segredo1!"));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/pending-approval", { replace: true }));
    expect(queryClient.getQueryData(["primeiro-acesso"])).toBe(false);
  });

  it("Criar conta com a validação do cadastro fora do ar não mostra texto técnico", async () => {
    auth.signUp.mockResolvedValue({
      error: "Falha ao validar cadastro. Esta função ainda não foi publicada neste projeto — publique as edge functions e tente de novo.",
    });
    primeiroAcesso.valor = true;
    render(<AuthLayout />);

    digitar("auth-nome", "Ana Souza");
    digitar("auth-email", "ana@empresa.com.br");
    digitar("auth-senha", "Segredo1!");
    digitar("auth-confirmar", "Segredo1!");
    fireEvent.click(screen.getByTestId("auth-criar"));

    expect(await screen.findByText("Não deu para criar a conta agora. Tente de novo em instantes.")).toBeInTheDocument();
    expect(screen.queryByText(/edge functions/)).toBeNull();
  });
});
