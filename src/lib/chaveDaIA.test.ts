import { describe, expect, it } from "vitest";
import {
  AVISO_NAO_CONFERIDA, ID_DO_MODELO_DAS_RESPOSTAS, MODELO_DAS_RESPOSTAS, MSG_CHAVE_DEMOROU, MSG_CHAVE_NAO_GUARDOU,
  MSG_CHAVE_SEM_REDE, MSG_CHAVE_SESSAO_EXPIROU, PASSOS_DA_CHAVE, SERVICO_DA_CHAVE_DE_IA, lerChaveGuardada,
} from "./chaveDaIA";
import { PADRAO, SERVICOS_DE_IA } from "../../supabase/functions/_shared/modelosDeIA";
import { AVISO_NAO_CONFERIDA as AVISO_DO_SERVIDOR, AVISO_SEM_SALDO } from "../../supabase/functions/_shared/chaveAnthropic";

describe("chave de IA: a tela e o servidor dizem a mesma coisa", () => {
  it("o modelo que a tela anuncia é o que o servidor usa nas respostas", () => {
    expect(ID_DO_MODELO_DAS_RESPOSTAS).toBe(PADRAO.anthropic.chat);
    // O nome para a pessoa sai do id: "claude-haiku-5-5" → "Claude Haiku 5.5".
    const [marca, familia, ...versao] = ID_DO_MODELO_DAS_RESPOSTAS.split("-");
    const titulo = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
    expect(MODELO_DAS_RESPOSTAS).toBe(`${titulo(marca)} ${titulo(familia)} ${versao.join(".")}`);
  });

  it("o serviço é o mesmo nome que a fila de IA lê no cofre", () => {
    expect(SERVICO_DA_CHAVE_DE_IA).toBe(SERVICOS_DE_IA.anthropic);
  });

  it("o aviso de reserva da tela é o do servidor", () => {
    expect(AVISO_NAO_CONFERIDA).toBe(AVISO_DO_SERVIDOR);
  });

  it("o passo a passo tem quatro passos, e diz como reconhecer a chave", () => {
    expect(PASSOS_DA_CHAVE).toHaveLength(4);
    expect(PASSOS_DA_CHAVE.join(" ")).toContain("sk-ant-");
  });
});

describe("lerChaveGuardada", () => {
  it("conferência ok: sem aviso", () => {
    expect(lerChaveGuardada({ success: true, conferencia: "ok" })).toEqual({ conferencia: "ok", aviso: null });
    // Aviso que viesse junto de um ok não é mostrado.
    expect(lerChaveGuardada({ success: true, conferencia: "ok", aviso: "x" })).toEqual({ conferencia: "ok", aviso: null });
  });

  it("guardada com ressalva: o aviso do servidor", () => {
    expect(lerChaveGuardada({ success: true, conferencia: "sem_saldo", aviso: AVISO_SEM_SALDO }))
      .toEqual({ conferencia: "sem_saldo", aviso: AVISO_SEM_SALDO });
    // Ressalva sem texto ganha o aviso neutro: a tela nunca mostra um aviso vazio.
    expect(lerChaveGuardada({ success: true, conferencia: "no_limite" })).toEqual({ conferencia: "no_limite", aviso: AVISO_NAO_CONFERIDA });
    expect(lerChaveGuardada({ success: true, conferencia: "sem_acesso", aviso: "   " }).aviso).toBe(AVISO_NAO_CONFERIDA);
  });

  it("function antiga (sem `conferencia`) ou resposta estranha: guardada, mas não conferida", () => {
    const naoConferida = { conferencia: "nao_conferida", aviso: AVISO_NAO_CONFERIDA };
    expect(lerChaveGuardada({ success: true })).toEqual(naoConferida);
    expect(lerChaveGuardada({ success: true, conferencia: "recusada" })).toEqual(naoConferida);
    expect(lerChaveGuardada(null)).toEqual(naoConferida);
    expect(lerChaveGuardada("ok")).toEqual(naoConferida);
  });
});

describe("os textos de falha ao guardar", () => {
  const TEXTOS = { MSG_CHAVE_SESSAO_EXPIROU, MSG_CHAVE_SEM_REDE, MSG_CHAVE_DEMOROU, MSG_CHAVE_NAO_GUARDOU };

  it("nenhum tem travessão", () => {
    for (const [nome, texto] of Object.entries(TEXTOS)) {
      expect(texto, nome).not.toMatch(/[\u2013\u2014]/);
      expect(texto.trim(), nome).not.toBe("");
    }
  });

  it("só o da sessão afirma que a chave não foi guardada (no tempo esgotado e no genérico, não dá para saber)", () => {
    const afirmam = Object.entries(TEXTOS)
      .filter(([, texto]) => texto.includes("A chave não foi guardada."))
      .map(([nome]) => nome);
    expect(afirmam).toEqual(["MSG_CHAVE_SESSAO_EXPIROU"]);
  });
});
