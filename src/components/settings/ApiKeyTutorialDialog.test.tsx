import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { bloco, lerCss } from "@/test/css";
import { ApiKeyTutorialDialog } from "./ApiKeyTutorialDialog";

describe("ApiKeyTutorialDialog", () => {
  it("o gatilho fica do tamanho do rótulo, também na grade do WhatsApp (sem a faixa no hover)", () => {
    render(<ApiKeyTutorialDialog service="meta_whatsapp" />);
    expect(screen.getByTestId("api-key-tutorial-trigger").className).toMatch(/gatilhoDoPassoAPasso/);
    const css = lerCss("components/settings/integracoes/Integracoes.module.css");
    expect(bloco(css, ".gatilhoDoPassoAPasso")).toMatch(/justify-self: start;/);
  });

  it("diz que a chave fica no cofre, sem 'Vault' na tela", async () => {
    render(<ApiKeyTutorialDialog service="elevenlabs" />);
    fireEvent.click(screen.getByTestId("api-key-tutorial-trigger"));
    const janela = await screen.findByRole("dialog");
    expect(janela).toHaveTextContent("A chave fica guardada no cofre e não volta para a tela.");
    expect(janela.textContent).not.toMatch(/Vault/);
  });
});
