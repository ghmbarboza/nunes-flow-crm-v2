import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { memoriaVazia, type MemoriaDoLead } from "@/lib/clientMemory";
import { ContactMemoryCard } from "./ContactMemoryCard";

const memoria = vi.hoisted(() => ({ atual: null as MemoriaDoLead | null }));

vi.mock("@/hooks/useClientMemory", () => ({
  useClientMemory: () => ({ data: memoria.atual, isLoading: false }),
  useConfirmMemoryField: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

function comNota(score: number | null): MemoriaDoLead {
  const base = memoriaVazia();
  return { ...base, sales_intelligence: { ...base.sales_intelligence, score } };
}

describe("ContactMemoryCard: o número da IA", () => {
  it("vira \"Qualificação da IA: 82\", sem \"Score\" (a pontuação é outra coisa)", () => {
    memoria.atual = comNota(82);
    render(<ContactMemoryCard contactId="c1" />);
    expect(screen.getByTestId("memory-score")).toHaveTextContent("Qualificação da IA: 82");
    expect(screen.getByTestId("contact-memory")).not.toHaveTextContent(/score/i);
  });

  it("sem qualificação da IA, o selo não aparece", () => {
    memoria.atual = comNota(null);
    render(<ContactMemoryCard contactId="c1" />);
    expect(screen.queryByTestId("memory-score")).toBeNull();
  });
});
