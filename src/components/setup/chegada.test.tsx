import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GUARDA_DA_CHEGADA_MS, useGuardaDaChegada } from "./chegada";

function Tela({ ligada, onClique }: { ligada?: boolean; onClique: () => void }) {
  const segurar = useGuardaDaChegada(ligada);
  return (
    <section onClickCapture={segurar}>
      <button type="button" onClick={onClique}>
        pular
      </button>
      <a href="https://exemplo.test/" target="_blank" rel="noreferrer">
        abrir
      </a>
    </section>
  );
}

describe("useGuardaDaChegada", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("durante a guarda, o clique não chega ao botão e o link é cancelado; os controles não mudam", () => {
    const onClique = vi.fn();
    render(<Tela onClique={onClique} />);
    vi.advanceTimersByTime(GUARDA_DA_CHEGADA_MS - 1);
    fireEvent.click(screen.getByText("pular"));
    expect(onClique).not.toHaveBeenCalled();
    // `fireEvent.click` devolve falso quando o padrão foi cancelado (o link não abre).
    expect(fireEvent.click(screen.getByText("abrir"))).toBe(false);
    expect(screen.getByText("pular")).not.toBeDisabled();
    expect(screen.getByText("pular")).not.toHaveAttribute("aria-disabled");
  });

  it("passada a guarda, tudo vale", () => {
    const onClique = vi.fn();
    render(<Tela onClique={onClique} />);
    vi.advanceTimersByTime(GUARDA_DA_CHEGADA_MS);
    fireEvent.click(screen.getByText("pular"));
    expect(onClique).toHaveBeenCalledTimes(1);
    expect(fireEvent.click(screen.getByText("abrir"))).toBe(true);
  });

  it("desligada (a tela abriu numa reabertura): não segura nada, nem arma relógio", () => {
    const onClique = vi.fn();
    render(<Tela ligada={false} onClique={onClique} />);
    expect(vi.getTimerCount()).toBe(0);
    fireEvent.click(screen.getByText("pular"));
    expect(onClique).toHaveBeenCalledTimes(1);
  });

  it("ao desmontar, o relógio não fica para trás", () => {
    const { unmount } = render(<Tela onClique={vi.fn()} />);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
