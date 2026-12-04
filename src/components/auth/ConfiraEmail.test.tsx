import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Reenvio } from "./confirmacao";

const reenviar = vi.hoisted(() => vi.fn());
vi.mock("./confirmacao", () => ({ reenviarConfirmacao: reenviar }));

import { ConfiraEmail, TEXTO_DOIS_PASSOS } from "./ConfiraEmail";

const EMAIL = "ana@empresa.com.br";

function abrir(props: { origem?: "criar" | "entrar"; envio?: Reenvio; precisaAprovacao?: boolean } = {}) {
  const aoVoltar = vi.fn();
  const r = render(
    <ConfiraEmail
      email={EMAIL}
      origem={props.origem ?? "entrar"}
      envio={props.envio ?? { ok: true }}
      precisaAprovacao={props.precisaAprovacao}
      aoVoltar={aoVoltar}
    />,
  );
  return { ...r, aoVoltar };
}

const botaoReenviar = () => screen.getByTestId("auth-reenviar");

async function passar(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  reenviar.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ConfiraEmail: o que o cartão diz", () => {
  it("no Entrar, com o link novo: o título recebe o foco e o reenvio espera 60 segundos", async () => {
    abrir();
    const titulo = screen.getByRole("heading", { name: "Confira seu e-mail" });
    expect(titulo).toHaveFocus();
    expect(screen.getByTestId("auth-confira-email")).toHaveTextContent(
      `Enviamos um novo link de confirmação para ${EMAIL}. Abra o link e depois entre.`,
    );
    expect(screen.getByTestId("auth-ir-entrar")).toHaveTextContent("Voltar para Entrar");
    expect(botaoReenviar()).toHaveTextContent("Reenviar em 60 s");
    expect(botaoReenviar()).toHaveAttribute("aria-disabled", "true");
    // Esperando, o toque não faz nada.
    fireEvent.click(botaoReenviar());
    expect(reenviar).not.toHaveBeenCalled();
    await passar(59_000);
    expect(botaoReenviar()).toHaveTextContent("Reenviar em 1 s");
    await passar(1_000);
    expect(botaoReenviar()).toHaveTextContent("Reenviar o link");
    expect(botaoReenviar()).not.toHaveAttribute("aria-disabled");
  });

  it("no Entrar, quando um link saiu há pouco: diz isso e conta os segundos do Auth", () => {
    abrir({ envio: { ok: false, segundos: 42 } });
    expect(screen.getByTestId("auth-confira-email")).toHaveTextContent(
      `Enviamos um link de confirmação para ${EMAIL} há pouco. Abra o link e depois entre.`,
    );
    expect(botaoReenviar()).toHaveTextContent("Reenviar em 42 s");
  });

  it("no Entrar, quando o envio falhou: diz o que falta, mostra o aviso e libera o reenvio", () => {
    abrir({ envio: { ok: false, erro: "Sem conexão com a internet. Confira a sua rede e tente de novo." } });
    expect(screen.getByTestId("auth-confira-email")).toHaveTextContent(
      `Falta confirmar o e-mail ${EMAIL}. Abra o link que enviamos para ele e depois entre.`,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Sem conexão com a internet.");
    expect(botaoReenviar()).toHaveTextContent("Reenviar o link");
    expect(botaoReenviar()).not.toHaveAttribute("aria-disabled");
  });

  it("no Criar conta: o texto de sempre, e os dois passos só quando a cópia também exige aprovação", () => {
    const { unmount } = abrir({ origem: "criar" });
    expect(screen.getByTestId("auth-confira-email")).toHaveTextContent(
      `Enviamos um link de confirmação para ${EMAIL}. Abra o link e depois entre na sua conta.`,
    );
    expect(screen.getByTestId("auth-ir-entrar")).toHaveTextContent("Ir para Entrar");
    expect(screen.queryByText(TEXTO_DOIS_PASSOS)).not.toBeInTheDocument();
    unmount();
    abrir({ origem: "criar", precisaAprovacao: true });
    expect(screen.getByText(TEXTO_DOIS_PASSOS)).toBeInTheDocument();
  });

  it("o anúncio de abertura entra na região depois de montar, para ser lido", async () => {
    abrir();
    const regiao = () => screen.getAllByRole("status").find((el) => el.getAttribute("aria-live") === "polite");
    expect(regiao()?.textContent).toBe("");
    await passar(0);
    expect(regiao()).toHaveTextContent(`Confira seu e-mail. Enviamos um novo link de confirmação para ${EMAIL}.`);
  });

  it("o rodapé manda olhar o spam se não chegar", () => {
    abrir();
    expect(screen.getByTestId("auth-confira-email")).toHaveTextContent("Se não chegar em alguns minutos, olhe a caixa de spam.");
  });

  it("o botão de voltar chama a volta para o Entrar", () => {
    const { aoVoltar } = abrir();
    fireEvent.click(screen.getByTestId("auth-ir-entrar"));
    expect(aoVoltar).toHaveBeenCalledTimes(1);
  });
});

describe("ConfiraEmail: o reenvio", () => {
  const liberado = () => abrir({ envio: { ok: false, erro: "Não deu para enviar um link novo agora. Tente de novo em instantes." } });

  it("deu certo: avisa e volta a esperar 60 segundos", async () => {
    reenviar.mockResolvedValue({ ok: true });
    liberado();
    await act(async () => {
      fireEvent.click(botaoReenviar());
    });
    expect(reenviar).toHaveBeenCalledWith(EMAIL);
    // O leitor de tela ouve pela região de anúncio do cartão, já montada.
    expect(screen.getAllByRole("status").some((el) => el.textContent === `Enviamos outro link para ${EMAIL}.`)).toBe(true);
    expect(screen.getByTestId("auth-confira-email")).toHaveTextContent(`Enviamos outro link para ${EMAIL}.`);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(botaoReenviar()).toHaveTextContent("Reenviar em 60 s");
  });

  it("o Auth pediu espera: o botão conta os segundos dele", async () => {
    reenviar.mockResolvedValue({ ok: false, segundos: 30 });
    liberado();
    await act(async () => {
      fireEvent.click(botaoReenviar());
    });
    expect(botaoReenviar()).toHaveTextContent("Reenviar em 30 s");
  });

  it("deu erro: o aviso de erro diz o que fazer", async () => {
    reenviar.mockResolvedValue({ ok: false, erro: "Muitas tentativas em pouco tempo. Espere alguns minutos e tente de novo." });
    liberado();
    await act(async () => {
      fireEvent.click(botaoReenviar());
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Muitas tentativas em pouco tempo.");
    expect(botaoReenviar()).toHaveTextContent("Reenviar o link");
  });

  it("dois toques seguidos fazem um envio só", async () => {
    let responder: (r: Reenvio) => void = () => {};
    reenviar.mockImplementation(() => new Promise<Reenvio>((r) => (responder = r)));
    liberado();
    fireEvent.click(botaoReenviar());
    fireEvent.click(botaoReenviar());
    expect(botaoReenviar()).toHaveTextContent("Enviando o link");
    expect(botaoReenviar()).toHaveAttribute("aria-disabled", "true");
    await act(async () => {
      responder({ ok: true });
    });
    expect(reenviar).toHaveBeenCalledTimes(1);
  });
});
