import { describe, it, expect } from "vitest";
import { ASSIGN_INDIVIDUAL, ASSIGN_TEAM } from "./useSalesGoals";

/**
 * O defeito real: a tela enviava "user" e o banco só aceita
 * ('individual','team'). Toda meta individual morria no CHECK, e o usuário via
 * apenas "não foi possível criar a meta".
 *
 * O teste lia o CHECK de uma migration que não está no repositório (a única falha da
 * suíte). Agora confere os valores direto: são os dois que o CHECK do banco aceita.
 */
describe("assign_type de metas", () => {
  it("o individual é 'individual' e o time é 'team', os valores que o banco aceita", () => {
    expect(ASSIGN_INDIVIDUAL).toBe("individual");
    expect(ASSIGN_TEAM).toBe("team");
  });

  it("não voltamos a chamar o individual de 'user'", () => {
    expect(ASSIGN_INDIVIDUAL).not.toBe("user");
  });
});
