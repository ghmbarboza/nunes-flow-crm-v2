import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { GuiaEmVideo } from "./GuiaEmVideo";
import { guiaDoCrm, guiaDoSistema } from "@/lib/guias";
import { ID_ENTRADA_CHAT } from "@/components/conversa";

describe("GuiaEmVideo", () => {
  it("sem guia, não mostra nada", () => {
    render(<GuiaEmVideo guia={null} />);
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    expect(screen.queryByTestId("guia-reabrir")).toBeNull();
  });

  it("com guia, abre sozinho com o vídeo certo, mudo e com controles", () => {
    render(<GuiaEmVideo guia={guiaDoCrm("pipedrive", "configuracoes")} />);
    const video = screen.getByTestId("guia-video") as HTMLVideoElement;
    expect(video.getAttribute("src")).toMatch(/guias\/guia-pipedrive-configuracoes\.mp4$/);
    expect(video.getAttribute("poster")).toMatch(/guias\/guia-pipedrive-configuracoes\.jpg$/);
    expect(video.muted).toBe(true);
    expect(video.controls).toBe(true);
    expect(screen.getByRole("dialog", { name: "Como conectar o Pipedrive" })).toBeTruthy();
  });

  it("fechado, vira o botão do canto, que abre de novo", () => {
    render(<GuiaEmVideo guia={guiaDoSistema("bling")} />);
    fireEvent.click(screen.getByTestId("guia-fechar"));
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    fireEvent.click(screen.getByTestId("guia-reabrir"));
    expect(screen.getByTestId("guia-popup")).toBeTruthy();
  });

  it("o botão do canto se marca para subir acima do botão da assistente (o CSS dela decide)", () => {
    render(<GuiaEmVideo guia={guiaDoSistema("bling")} abrirSozinho={false} />);
    expect(screen.getByTestId("guia-reabrir")).toHaveAttribute("data-acima-do-canto");
  });

  it("fecha com Esc e com o clique fora, mas não com o clique dentro", () => {
    render(<GuiaEmVideo guia={guiaDoSistema("omie")} />);
    fireEvent.click(screen.getByTestId("guia-popup"));
    expect(screen.getByTestId("guia-popup")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    fireEvent.click(screen.getByTestId("guia-reabrir"));
    // Arrastar de dentro (a barra do vídeo) e soltar no fundo não fecha.
    fireEvent.mouseDown(screen.getByTestId("guia-video"));
    fireEvent.click(screen.getByTestId("guia-fundo"));
    expect(screen.getByTestId("guia-popup")).toBeTruthy();
    fireEvent.mouseDown(screen.getByTestId("guia-fundo"));
    fireEvent.click(screen.getByTestId("guia-fundo"));
    expect(screen.queryByTestId("guia-popup")).toBeNull();
  });

  it("o Esc que outro já tratou não fecha o guia", () => {
    render(<GuiaEmVideo guia={guiaDoSistema("omie")} />);
    const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    e.preventDefault();
    document.dispatchEvent(e);
    expect(screen.getByTestId("guia-popup")).toBeTruthy();
  });

  it("o foco vai para o X ao abrir e para o botão do canto ao fechar; o Tab fica no popup", () => {
    render(<GuiaEmVideo guia={guiaDoSistema("omie")} />);
    expect(document.activeElement).toBe(screen.getByTestId("guia-fechar"));
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByTestId("guia-video"));
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByTestId("guia-fechar"));
    fireEvent.click(screen.getByTestId("guia-fechar"));
    expect(document.activeElement).toBe(screen.getByTestId("guia-reabrir"));
    expect(screen.getByRole("button", { name: "Ver o guia em vídeo: Como conectar o Omie" })).toBeTruthy();
  });

  it("com o botão do canto escondido (o convite da assistente na tela), o foco vai para o botão da assistente", () => {
    const estilo = document.createElement("style");
    estilo.textContent = "[data-acima-do-canto] { display: none; }";
    document.head.appendChild(estilo);
    const canto = document.createElement("button");
    canto.id = "canto-assistente";
    document.body.appendChild(canto);
    try {
      render(<GuiaEmVideo guia={guiaDoSistema("omie")} />);
      fireEvent.click(screen.getByTestId("guia-fechar"));
      expect(document.activeElement).toBe(canto);
    } finally {
      estilo.remove();
      canto.remove();
    }
  });

  it("sem abrirSozinho, mostra só o botão do canto; quando ele liga, o popup abre", () => {
    const g = guiaDoSistema("bling");
    const { rerender } = render(<GuiaEmVideo guia={g} abrirSozinho={false} />);
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    expect(screen.getByTestId("guia-reabrir")).toBeTruthy();
    rerender(<GuiaEmVideo guia={g} abrirSozinho />);
    expect(screen.getByTestId("guia-popup")).toBeTruthy();
  });

  it("renderizar de novo com o mesmo guia não reabre o que a pessoa fechou", () => {
    const { rerender } = render(<GuiaEmVideo guia={guiaDoSistema("omie")} />);
    fireEvent.click(screen.getByTestId("guia-fechar"));
    rerender(<GuiaEmVideo guia={guiaDoSistema("omie")} />);
    expect(screen.queryByTestId("guia-popup")).toBeNull();
  });

  it("abre de novo sozinho quando o guia muda, e some quando o guia sai", () => {
    const { rerender } = render(<GuiaEmVideo guia={guiaDoSistema("omie")} />);
    fireEvent.click(screen.getByTestId("guia-fechar"));
    rerender(<GuiaEmVideo guia={guiaDoSistema("tiny")} />);
    expect(screen.getByTestId("guia-popup")).toBeTruthy();
    rerender(<GuiaEmVideo guia={null} />);
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    expect(screen.queryByTestId("guia-reabrir")).toBeNull();
  });

  describe("pedido", () => {
    it("quando o número sobe, o popup abre; o mesmo número não reabre o que a pessoa fechou", () => {
      const g = guiaDoSistema("omie");
      const { rerender } = render(<GuiaEmVideo guia={g} abrirSozinho={false} pedido={0} />);
      expect(screen.queryByTestId("guia-popup")).toBeNull();
      rerender(<GuiaEmVideo guia={g} abrirSozinho={false} pedido={1} />);
      expect(screen.getByTestId("guia-popup")).toBeTruthy();
      fireEvent.click(screen.getByTestId("guia-fechar"));
      rerender(<GuiaEmVideo guia={g} abrirSozinho={false} pedido={1} />);
      expect(screen.queryByTestId("guia-popup")).toBeNull();
      rerender(<GuiaEmVideo guia={g} abrirSozinho={false} pedido={2} />);
      expect(screen.getByTestId("guia-popup")).toBeTruthy();
    });

    it("o número com que nasce não abre nada; o que desce também não", () => {
      const g = guiaDoSistema("bling");
      const { rerender } = render(<GuiaEmVideo guia={g} abrirSozinho={false} pedido={3} />);
      expect(screen.queryByTestId("guia-popup")).toBeNull();
      rerender(<GuiaEmVideo guia={g} abrirSozinho={false} pedido={0} />);
      expect(screen.queryByTestId("guia-popup")).toBeNull();
      // De nada para um número: é um pedido.
      rerender(<GuiaEmVideo guia={g} abrirSozinho={false} />);
      rerender(<GuiaEmVideo guia={g} abrirSozinho={false} pedido={1} />);
      expect(screen.getByTestId("guia-popup")).toBeTruthy();
    });

    it("o pedido e o guia chegando juntos abrem o guia novo", () => {
      const { rerender } = render(<GuiaEmVideo guia={null} abrirSozinho={false} pedido={0} />);
      rerender(<GuiaEmVideo guia={guiaDoSistema("tiny")} abrirSozinho={false} pedido={1} />);
      expect(screen.getByRole("dialog", { name: "Como conectar o Tiny" })).toBeTruthy();
    });

    it("soComPedido: nada no canto; abre com o pedido e, fechado, some e devolve o foco", () => {
      const g = guiaDoSistema("omie");
      const quem = document.createElement("button");
      document.body.appendChild(quem);
      const { rerender } = render(<GuiaEmVideo guia={g} pedido={0} soComPedido />);
      expect(screen.queryByTestId("guia-popup")).toBeNull();
      expect(screen.queryByTestId("guia-reabrir")).toBeNull();
      quem.focus();
      rerender(<GuiaEmVideo guia={g} pedido={1} soComPedido />);
      expect(screen.getByTestId("guia-popup")).toBeTruthy();
      fireEvent.click(screen.getByTestId("guia-fechar"));
      expect(screen.queryByTestId("guia-popup")).toBeNull();
      expect(screen.queryByTestId("guia-reabrir")).toBeNull();
      expect(document.activeElement).toBe(quem);
      quem.remove();
    });

    it("soComPedido aberto pelo menu (foco solto no body): ao fechar, o foco vai para o campo da conversa", () => {
      const g = guiaDoSistema("omie");
      const entrada = document.createElement("input");
      entrada.id = ID_ENTRADA_CHAT;
      document.body.appendChild(entrada);
      try {
        const { rerender } = render(<GuiaEmVideo guia={g} pedido={0} soComPedido />);
        expect(document.activeElement).toBe(document.body);
        rerender(<GuiaEmVideo guia={g} pedido={1} soComPedido />);
        fireEvent.click(screen.getByTestId("guia-fechar"));
        expect(document.activeElement).toBe(entrada);
      } finally {
        entrada.remove();
      }
    });

    it("soComPedido com quem pediu fora da página: ao fechar, o foco vai para o campo da conversa", () => {
      const g = guiaDoSistema("omie");
      const entrada = document.createElement("input");
      entrada.id = ID_ENTRADA_CHAT;
      document.body.appendChild(entrada);
      const quem = document.createElement("button");
      document.body.appendChild(quem);
      try {
        const { rerender } = render(<GuiaEmVideo guia={g} pedido={0} soComPedido />);
        quem.focus();
        rerender(<GuiaEmVideo guia={g} pedido={1} soComPedido />);
        quem.remove();
        fireEvent.click(screen.getByTestId("guia-fechar"));
        expect(document.activeElement).toBe(entrada);
      } finally {
        entrada.remove();
      }
    });

    it("soComPedido: o rodapé não fala do canto (não há botão lá); com o canto, fala", () => {
      const g = guiaDoSistema("omie");
      const { rerender, unmount } = render(<GuiaEmVideo guia={g} pedido={0} soComPedido />);
      rerender(<GuiaEmVideo guia={g} pedido={1} soComPedido />);
      expect(screen.getByTestId("guia-rodape").textContent).toBe("Feche para seguir os passos.");
      unmount();
      render(<GuiaEmVideo guia={g} />);
      expect(screen.getByTestId("guia-rodape").textContent).toBe("Feche para seguir os passos. O guia fica no canto de baixo da tela.");
    });

    it("soComPedido (a leitura ampla): título e rodapé em 16 px e o X com 44 px; sem ele, como antes", () => {
      const g = guiaDoSistema("omie");
      const { rerender, unmount } = render(<GuiaEmVideo guia={g} pedido={0} soComPedido />);
      rerender(<GuiaEmVideo guia={g} pedido={1} soComPedido />);
      expect(screen.getByTestId("guia-titulo")).toHaveClass("text-base");
      expect(screen.getByTestId("guia-rodape")).toHaveClass("text-base");
      expect(screen.getByTestId("guia-fechar")).toHaveClass("h-11", "w-11");
      unmount();
      render(<GuiaEmVideo guia={g} />);
      expect(screen.getByTestId("guia-titulo")).toHaveClass("text-sm");
      expect(screen.getByTestId("guia-rodape")).toHaveClass("text-xs");
      expect(screen.getByTestId("guia-fechar")).toHaveClass("h-8", "w-8");
    });

    it("sem guia, o pedido não mostra nada", () => {
      const { rerender } = render(<GuiaEmVideo guia={null} pedido={0} />);
      rerender(<GuiaEmVideo guia={null} pedido={1} />);
      expect(screen.queryByTestId("guia-popup")).toBeNull();
      expect(screen.queryByTestId("guia-reabrir")).toBeNull();
    });
  });
});
