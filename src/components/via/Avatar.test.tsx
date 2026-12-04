import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { bloco, lerCss } from "@/test/css";
import { Avatar } from "./Avatar";

describe("Avatar", () => {
  it("o tamanho vai no atributo; sem foto, as iniciais", () => {
    const { container } = render(<Avatar nome="Ana Souza" tamanho="gg" />);
    const avatar = container.firstElementChild!;
    expect(avatar).toHaveAttribute("data-tamanho", "gg");
    expect(avatar).toHaveTextContent("AS");
  });

  it("o tamanho gg tem 64 px (a foto do próprio perfil)", () => {
    const regra = bloco(lerCss("components/via/Avatar.module.css"), ".avatar[data-tamanho='gg']");
    expect(regra).toContain("width: 64px");
    expect(regra).toContain("height: 64px");
  });
});
