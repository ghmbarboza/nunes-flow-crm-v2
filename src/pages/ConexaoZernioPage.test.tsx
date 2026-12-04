import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import ConexaoZernioPage from "./ConexaoZernioPage";

/** BroadcastChannel de mentira: guarda o que foi postado em cada canal. */
const postados: { canal: string; dados: unknown }[] = [];
class CanalFalso {
  constructor(public name: string) {}
  postMessage(dados: unknown) { postados.push({ canal: this.name, dados }); }
  close() {}
  onmessage: ((ev: MessageEvent) => void) | null = null;
}

function abrir(busca: string) {
  return render(
    <MemoryRouter initialEntries={[`/conexao/zernio${busca}`]}>
      <ConexaoZernioPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  postados.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("ConexaoZernioPage — a volta do login do Zernio", () => {
  it("conectou: diz o canal e a conta, avisa a aba de origem e se fecha", () => {
    vi.useFakeTimers();
    vi.stubGlobal("BroadcastChannel", CanalFalso);
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    abrir("?connected=whatsapp&profileId=p1&accountId=a1&username=Cl%C3%ADnica+Sorriso&request_id=r&stage=callback");

    expect(screen.getByTestId("conexao-zernio-ok")).toHaveTextContent("WhatsApp conectado — Clínica Sorriso");
    expect(postados).toEqual([{ canal: "via:zernio-conexao", dados: { ok: true, platform: "whatsapp", username: "Clínica Sorriso", accountId: "a1" } }]);
    expect(screen.getByText(/Fechando esta aba/)).toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(1500); });
    expect(close).toHaveBeenCalled();
    expect(screen.getByText(/Pode fechar esta aba/)).toBeInTheDocument();
    close.mockRestore();
  });

  it("recusou: mostra a explicação do Zernio e manda voltar para o CRM; a aba de origem também fica sabendo", () => {
    vi.stubGlobal("BroadcastChannel", CanalFalso);
    abrir("?error=oauth_denied&platform=instagram&error_message=Autoriza%C3%A7%C3%A3o+cancelada&is_user_fixable=true");

    expect(screen.getByTestId("conexao-zernio-erro")).toHaveTextContent("O Zernio não conectou o Instagram");
    expect(screen.getByText(/Autorização cancelada/)).toBeInTheDocument();
    expect(screen.getByText(/tente de novo/)).toBeInTheDocument();
    expect(postados[0]?.dados).toMatchObject({ ok: false, platform: "instagram", erro: "oauth_denied", corrigivel: true });
  });

  it("sem o BroadcastChannel (navegador antigo), pede para atualizar na aba do CRM", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    abrir("?connected=facebook&accountId=a2");
    expect(screen.getByText(/clique em Atualizar/)).toBeInTheDocument();
  });

  it("aberta sem o retorno do Zernio, explica e aponta para Canais", () => {
    abrir("");
    expect(screen.getByText("Nada para fazer aqui")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Canais" })).toHaveAttribute("href", "/whatsapp");
  });
});
