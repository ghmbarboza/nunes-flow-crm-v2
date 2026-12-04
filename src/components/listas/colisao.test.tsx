import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

// O Radix não escreve o collisionPadding no DOM: o conteúdo do menu é trocado por um
// que guarda as props recebidas.
const propsDoConteudo: Record<string, unknown>[] = [];
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) => {
    propsDoConteudo.push(props);
    return <div>{children}</div>;
  },
}));

import { MaisAcoes } from "./MaisAcoes";
import { MenuDaLinha } from "./MenuDaLinha";

describe("menus das listas no celular", () => {
  it("o 'Mais ações' não encosta na borda da tela", () => {
    propsDoConteudo.length = 0;
    render(<MaisAcoes>item</MaisAcoes>);
    expect(propsDoConteudo.at(-1)).toMatchObject({ collisionPadding: 8 });
  });

  it("o '...' da linha não encosta na borda da tela", () => {
    propsDoConteudo.length = 0;
    render(<MenuDaLinha rotulo="Ações para Ana">item</MenuDaLinha>);
    expect(propsDoConteudo.at(-1)).toMatchObject({ collisionPadding: 8 });
  });
});
