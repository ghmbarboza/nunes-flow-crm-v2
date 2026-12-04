import { useMemo, useState } from "react";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { Botao, Cartao, CartaoTopo, Esqueleto, EstadoVazio, Selo } from "@/components/via";
import {
  usePromptVersions, useRevertPromptVersion, type PromptVersion,
} from "@/hooks/useAIConfig";
import { useOrgMemberNames } from "@/hooks/useOrgMembers";
import { formatDateTime } from "@/lib/format";
import { notaDoAssistente } from "@/lib/assistente/propostas";
import { s } from "./estilos";

/**
 * Diff linha a linha entre duas versões do prompt. Implementação simples por
 * linha (não LCS): marca linhas presentes só numa das versões. Suficiente para
 * o usuário ver o que mudou entre a versão atual e a anterior.
 */
function diffLines(previous: string, current: string) {
  const prev = new Set(previous.split("\n"));
  const curr = new Set(current.split("\n"));
  const rows: { text: string; kind: "same" | "added" | "removed" }[] = [];
  for (const line of previous.split("\n")) {
    if (!curr.has(line)) rows.push({ text: line, kind: "removed" });
  }
  for (const line of current.split("\n")) {
    rows.push({ text: line, kind: prev.has(line) ? "same" : "added" });
  }
  return rows;
}

/** O selo "Assistente", ao lado de "Versão N", na versão aplicada pelo assistente. */
function SeloDoAssistente({ notes }: { notes: string | null }) {
  if (!notaDoAssistente(notes).doAssistente) return null;
  return (
    <span className="ml-2 inline-flex align-middle" data-testid="versao-selo-assistente">
      <Selo tom="ciano" compacto>Assistente</Selo>
    </span>
  );
}

/** A nota da versão numa linha própria, abaixo do título; a do assistente sem o prefixo. */
function NotaDaVersao({ notes }: { notes: string | null }) {
  const { resto } = notaDoAssistente(notes);
  if (!resto) return null;
  return (
    <p className={s.meta} data-testid="versao-nota">
      {resto}
    </p>
  );
}

export function PromptVersionsPanel() {
  const { data: versions, isLoading } = usePromptVersions();
  const revert = useRevertPromptVersion();
  const memberNames = useOrgMemberNames();
  const [selected, setSelected] = useState<PromptVersion | null>(null);

  // Versão comparada: a imediatamente anterior à selecionada.
  const previous = useMemo(() => {
    if (!selected || !versions) return null;
    return versions.find((v) => v.version === selected.version - 1) ?? null;
  }, [selected, versions]);

  const diff = useMemo(() => {
    if (!selected) return [];
    return diffLines(previous?.system_prompt ?? "", selected.system_prompt);
  }, [selected, previous]);

  const handleRevert = async (version: PromptVersion) => {
    try {
      await revert.mutateAsync(version);
      toast.success(`Prompt voltou para a versão ${version.version}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível voltar para esta versão.");
    }
  };

  if (isLoading) {
    return (
      <div className={s.pilha}>
        <Esqueleto forma="bloco" altura={56} raio="item" rotulo="Carregando as versões" />
        <Esqueleto forma="bloco" altura={56} raio="item" />
      </div>
    );
  }

  if (!versions || versions.length === 0) {
    return (
      <EstadoVazio
        forma="lista"
        oQueFalta="Nenhuma versão ainda"
        porQueImporta="Cada vez que você salvar a personalidade com outro prompt, uma versão fica guardada aqui."
        acao={null}
      />
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Cartao ariaLabelledby="versoes-titulo">
        <CartaoTopo id="versoes-titulo" titulo="Versões do prompt" apoio="Escolha uma para ver o que mudou em relação à anterior." />
        <ul className="-mx-2 grid gap-1">
          {versions.map((version) => {
            const escolhida = selected?.id === version.id;
            return (
              <li
                key={version.id}
                className="flex items-center justify-between gap-3 rounded-[var(--via-r-item)] p-2 transition-colors hover:bg-[var(--via-canvas)]"
                style={escolhida ? { background: "var(--via-canvas)", boxShadow: "inset 3px 0 0 var(--via-ciano-forte)" } : undefined}
              >
                <button type="button" className="min-w-0 flex-1 text-left" aria-pressed={escolhida} onClick={() => setSelected(version)}>
                  <p className="text-sm font-medium" style={{ color: "var(--via-tinta)" }}>
                    Versão {version.version}
                    <SeloDoAssistente notes={version.notes} />
                  </p>
                  <NotaDaVersao notes={version.notes} />
                  <p className={s.meta}>
                    {formatDateTime(version.created_at)}
                    {version.created_by && ` · ${memberNames.get(version.created_by) ?? ""}`}
                  </p>
                </button>
                <Botao
                  variante="contorno"
                  tamanho="compacto"
                  icone={<RotateCcw size={16} strokeWidth={1.5} />}
                  onClick={() => handleRevert(version)}
                  disabled={revert.isPending || version.version === versions[0].version}
                  aria-label={`Voltar a esta, versão ${version.version}`}
                >
                  Voltar a esta
                </Botao>
              </li>
            );
          })}
        </ul>
      </Cartao>

      <Cartao ariaLabelledby="diferencas-titulo">
        <CartaoTopo
          id="diferencas-titulo"
          titulo={selected ? `O que mudou na versão ${selected.version}` : "O que mudou"}
          apoio={selected ? (previous ? `Comparada com a versão ${previous.version}.` : "É a primeira versão.") : undefined}
        />
        {selected ? (
          <div className="max-h-96 overflow-auto rounded-[var(--via-r-item)] p-3 font-mono text-xs" style={{ background: "var(--via-canvas)" }}>
            {diff.map((row, i) => (
              <div
                key={i}
                style={{
                  color:
                    row.kind === "added"
                      ? "var(--via-sucesso)"
                      : row.kind === "removed"
                        ? "var(--via-erro)"
                        : "var(--via-tinta-2)",
                  textDecoration: row.kind === "removed" ? "line-through" : "none",
                  whiteSpace: "pre-wrap",
                }}
              >
                {row.kind === "added" ? "+ " : row.kind === "removed" ? "- " : "  "}
                {row.text || " "}
              </div>
            ))}
          </div>
        ) : (
          <p className={s.texto}>Escolha uma versão na lista para ver o que mudou em relação à anterior.</p>
        )}
      </Cartao>
    </div>
  );
}
