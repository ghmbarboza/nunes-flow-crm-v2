import { Aviso, Botao } from "@/components/via";
import { s } from "@/components/importacao/estilos";
import { TEXTO_AVISO_DEMO, textoDeEspera, textoDoFunil } from "@/components/importacao/textos";
import { textoDaBarra } from "@/lib/importacaoResumo";
import type { EstadoDaImportacao } from "@/lib/importacaoTipos";

/** Os dados de exemplo saem antes de a importação começar. */
export function AvisoDemo() {
  return (
    <div data-testid="dados-aviso-demo">
      <Aviso tom="info" compacto>{TEXTO_AVISO_DEMO}</Aviso>
    </div>
  );
}

/** A prévia do funil que vem com os dados. */
export function PreviaDoFunil({ etapas, extra }: { etapas: string[]; extra?: string | null }) {
  return (
    <div className="grid gap-1" data-testid="dados-funil-previa">
      <p className={s.subtitulo}>{textoDoFunil(etapas)}</p>
      {extra && <p className={s.meta}>{extra}</p>}
    </div>
  );
}

/**
 * O erro de quando a importação não começou (limpar o exemplo, o funil, o motor ocupado).
 * Fica na tela até a pessoa tentar de novo.
 */
export function ErroAoComecar({ texto, onTentar, ocupado }: { texto: string; onTentar: () => void; ocupado: boolean }) {
  return (
    <div data-testid="dados-erro">
      <Aviso
        tom="erro"
        compacto
        acao={<Botao variante="contorno" tamanho="compacto" onClick={onTentar} disabled={ocupado}>Tentar de novo</Botao>}
      >
        {texto}
      </Aviso>
    </div>
  );
}

/** Ao lado do botão desligado: o motor desta aba roda outra importação. */
export function EsperaDoMotor({ estado }: { estado: Extract<EstadoDaImportacao, { fase: "rodando" }> }) {
  return <span className={s.meta}>{textoDeEspera(textoDaBarra(estado))}</span>;
}

/**
 * A lista que não carregou (as conexões, as importações, as conversas): é erro, não vazio.
 * O testid é o que os e2e procuram para dizer que a tela quebrou.
 */
export function ErroAoCarregar({ titulo, erro, aoTentar }: { titulo: string; erro: unknown; aoTentar: () => void }) {
  return (
    <div data-testid="error-state">
      <Aviso
        tom="erro"
        titulo={titulo}
        acao={<Botao variante="contorno" tamanho="compacto" onClick={aoTentar}>Tentar de novo</Botao>}
      >
        {erro instanceof Error && erro.message ? erro.message : "Tente de novo em alguns minutos."}
      </Aviso>
    </div>
  );
}
