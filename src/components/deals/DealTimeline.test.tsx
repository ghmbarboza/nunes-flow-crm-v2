import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DealTimeline } from "./DealTimeline";

vi.mock("@/hooks/useDealTimeline", () => ({ useDealTimeline: () => ({ data: [], isLoading: false }) }));

describe("DealTimeline", () => {
  it("o vazio escreve \"E-mails\", com hífen", () => {
    render(<DealTimeline dealId="d1" contactId={null} />);
    expect(screen.getByText(/^Nada registrado ainda\. E-mails, atividades/)).toBeInTheDocument();
  });
});
