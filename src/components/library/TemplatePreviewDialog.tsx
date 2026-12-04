import { useId, useState } from "react";
import { ArrowRight } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Aviso, Botao } from "@/components/via";
import {
  aplicarContexto, lerConteudo, rotuloCategoria, rotuloSubcategoria, useOrgTemplateContext,
  type LibraryTemplate, type OrgTemplateContext,
} from "@/hooks/useLibraryTemplates";
import { s } from "./estilos";

/** Etapa da prévia: o título com o prazo (ou a pergunta) e um texto que se abre por inteiro. */
function Etapa({
  titulo, quando, assunto, corpo,
}: { titulo: string; quando: string; assunto?: string; corpo: string }) {
  const [aberto, setAberto] = useState(false);
  const idCorpo = useId();
  const longo = corpo.length > 220;
  const texto = aberto || !longo ? corpo : `${corpo.slice(0, 220)}…`;

  return (
    <div className={s.etapa}>
      <p className={s.etapaTitulo}>
        {titulo}: {quando}
      </p>
      {assunto && (
        <p className={s.corpo}>
          <span className={s.rotuloDoAssunto}>Assunto: </span>{assunto}
        </p>
      )}
      <p id={idCorpo} className={s.corpo}>{texto}</p>
      {longo && (
        <button
          type="button"
          onClick={() => setAberto((v) => !v)}
          className={s.verMais}
          aria-expanded={aberto}
          aria-controls={idCorpo}
        >
          {aberto ? "Ver menos" : "Ver completo"}
        </button>
      )}
    </div>
  );
}

function prazoEmDias(dias: number): string {
  if (dias === 0) return "na hora";
  return dias === 1 ? "1 dia depois" : `${dias} dias depois`;
}

function prazoEmHoras(horas: number): string {
  if (horas < 24) return horas === 1 ? "1 hora depois" : `${horas} horas depois`;
  const d = Math.round(horas / 24);
  return d === 1 ? "1 dia depois" : `${d} dias depois`;
}

/** O conteúdo da prévia, por categoria, com as variáveis já preenchidas. */
function Conteudo({ template, ctx }: { template: LibraryTemplate; ctx: Partial<OrgTemplateContext> }) {
  let c: ReturnType<typeof lerConteudo>;
  try {
    const bruto = lerConteudo(template);
    // O usuário vê o modelo como ele vai ficar NA EMPRESA DELE: {{company}},
    // {{sector}}, {{product}} e {{tone}} entram preenchidos antes de confirmar.
    // A substituição roda sobre o JSON serializado (cobre todas as formas de
    // conteúdo de uma vez), com os valores escapados para não quebrar o parse.
    const ctxEscapado = Object.fromEntries(
      Object.entries(ctx).map(([k, v]) => [k, v ? JSON.stringify(v).slice(1, -1) : v]),
    );
    c = JSON.parse(
      aplicarContexto(JSON.stringify(bruto), ctxEscapado),
    ) as ReturnType<typeof lerConteudo>;
  } catch (e) {
    return (
      <Aviso tom="erro" compacto>
        {e instanceof Error ? e.message : "Modelo inválido."}
      </Aviso>
    );
  }

  switch (c.tipo) {
    case "email_sequence":
      return (
        <div className={s.etapas}>
          {[...c.steps].sort((a, b) => a.order - b.order).map((p, i) => (
            <Etapa key={i} titulo={`Etapa ${i + 1}`} quando={prazoEmDias(p.delay_days)}
              assunto={p.subject} corpo={p.body} />
          ))}
        </div>
      );
    case "email_template":
      return <Etapa titulo="E-mail" quando="modelo único" assunto={c.subject} corpo={c.body} />;
    case "followup":
      return (
        <div className={s.etapas}>
          <p className={s.corpo}>
            {c.steps.length === 1 ? "1 tentativa" : `${c.steps.length} tentativas`} · até {c.max_attempts} no total
          </p>
          {[...c.steps].sort((a, b) => a.order - b.order).map((p, i) => (
            <Etapa key={i} titulo={`Tentativa ${i + 1}`} quando={prazoEmHoras(p.delay_hours)} corpo={p.message} />
          ))}
        </div>
      );
    case "automation": {
      const gatilho = c.trigger as { label?: string; type?: string };
      const acoes = (c.actions ?? []) as { label?: string; type?: string }[];
      return (
        <div className={s.etapas}>
          <div className={s.etapa}>
            <p className={s.etapaTitulo}>Quando</p>
            <p className={s.corpo}>{gatilho?.label ?? gatilho?.type ?? "gatilho não descrito"}</p>
          </div>
          <div className={s.etapa}>
            <p className={s.etapaTitulo}>Então</p>
            <ul className={s.lista}>
              {acoes.map((a, i) => <li key={i}>{a?.label ?? a?.type ?? "ação"}</li>)}
            </ul>
          </div>
        </div>
      );
    }
    case "ai_faq":
      return (
        <div className={s.etapas}>
          {c.faqs.map((f, i) => <Etapa key={i} titulo={`Pergunta ${i + 1}`} quando={f.question} corpo={f.answer} />)}
        </div>
      );
    case "ai_objection":
      return (
        <div className={s.etapas}>
          {c.objections.map((o, i) => <Etapa key={i} titulo={`Objeção ${i + 1}`} quando={o.objection} corpo={o.response} />)}
        </div>
      );
  }
}

export function TemplatePreviewDialog({
  template, onOpenChange, onUsar, ativando,
}: {
  template: LibraryTemplate | null;
  onOpenChange: (open: boolean) => void;
  onUsar: (t: LibraryTemplate) => void;
  ativando: boolean;
}) {
  const { data: ctx } = useOrgTemplateContext();
  // Follow-up é único por org: ativar substitui a cadência atual. Avisar antes é
  // obrigatório; as outras categorias só acrescentam.
  const substitui = template?.category === "followup";

  return (
    <Dialog open={!!template} onOpenChange={onOpenChange}>
      {/* No celular a janela rola por dentro: o "Usar este modelo" fica alcançável. */}
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto" data-testid="library-preview">
        {template && (
          <>
            <DialogHeader>
              <DialogTitle>{template.title}</DialogTitle>
              <DialogDescription>
                {rotuloCategoria(template.category)} · {rotuloSubcategoria(template.subcategory)}
              </DialogDescription>
            </DialogHeader>

            <div className={s.previa}>
              <p className={s.corpo}>{template.description}</p>
              {(ctx?.company || ctx?.sector || ctx?.product) && (
                <p className={s.corpo} data-testid="library-contexto-aviso">
                  Prévia com os dados da sua empresa: as variáveis do modelo já aparecem preenchidas, e a cópia
                  ativada nasce assim.
                </p>
              )}
              <Conteudo template={template} ctx={ctx ?? {}} />
            </div>

            {substitui && (
              <div data-testid="library-aviso-substitui">
                <Aviso tom="atencao" compacto>
                  A configuração de follow-up é única por organização. Ativar este modelo
                  substitui a cadência de tentativas atual.
                </Aviso>
              </div>
            )}

            <DialogFooter className={s.rodape}>
              <Botao variante="contorno" onClick={() => onOpenChange(false)} disabled={ativando}>
                Cancelar
              </Botao>
              <Botao
                onClick={() => onUsar(template)}
                carregando={ativando}
                iconeDepois={<ArrowRight size={18} strokeWidth={1.5} />}
                data-testid="library-usar"
              >
                Usar este modelo
              </Botao>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
