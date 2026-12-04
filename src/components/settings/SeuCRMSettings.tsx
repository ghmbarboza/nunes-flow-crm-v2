import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useOrganization } from "@/hooks/useSetup";
import {
  textoDoErroAoGuardarModelo,
  useFunilAtual,
  useGuardarModeloDoCRM,
  useModeloDoCRM,
} from "@/hooks/useModeloDoCRM";
import {
  MOTIVO_FUNIL_EM_CONFIGURACOES,
  fecharModelo,
  lerModelo,
  objetivoDe,
  type AreaDoModelo,
  type ModeloDoCRM,
} from "@/lib/modeloDoCRM";
import { AREAS } from "@/components/casca/areas";
import { Botao, Esqueleto } from "@/components/via";
import { PlanejadorDoCRM, type ResultadoDoPlanejador } from "@/components/modelo/PlanejadorDoCRM";
import { s } from "./primeiros-passos/estilos";

const ERRO_AO_ABRIR = "Não consegui abrir o seu CRM agora. Confira a sua internet e tente de novo.";

type Vista = "objetivos" | "previa";
/** O botão que abriu o planejador: o foco volta para ele ao fechar. */
type Origem = "planejar" | "ajustar" | "mudar-objetivo";

const rotuloDaArea = (id: AreaDoModelo) => AREAS.find((a) => a.id === id)?.rotulo ?? id;

/** "A", "A e B", "A, B e C". */
function emLista(itens: string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

/**
 * Configurações › Primeiros passos › O seu CRM: o resumo do modelo aprovado e
 * o planejador, aberto ali mesmo, para planejar, ajustar ou mudar o objetivo.
 * Aqui só o modelo se grava: o funil não se edita por esta tela (ele tem o
 * painel próprio) e os primeiros passos não mudam.
 */
export default function SeuCRMSettings() {
  const { modelo } = useModeloDoCRM();
  // A espera segue a leitura da organização, não o `carregando` do modelo (que tem
  // teto): antes de ela chegar, oferecer "Planejar" levaria a gravar um modelo novo
  // por cima do que existe.
  const { data: organizacao, isLoading: lendoOrganizacao, refetch: relerOrganizacao } = useOrganization();
  const lida = organizacao !== undefined;
  const [aberto, setAberto] = useState<Vista | null>(null);

  // Ao fechar o planejador, o foco volta para o botão que o abriu, e não para o
  // body (o planejador saiu da tela). "Planejar" some depois do primeiro Guardar:
  // aí o foco vai para "Ajustar".
  const origemRef = useRef<Origem | null>(null);
  const resumoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const origem = origemRef.current;
    if (aberto || !origem) return;
    origemRef.current = null;
    const resumo = resumoRef.current;
    const botao =
      resumo?.querySelector<HTMLElement>(`[data-testid="seu-crm-${origem}"]`) ??
      resumo?.querySelector<HTMLElement>('[data-testid="seu-crm-ajustar"]') ??
      resumo?.querySelector<HTMLElement>("button");
    botao?.focus({ preventScroll: true });
  }, [aberto]);

  const abrir = (vista: Vista, origem: Origem) => {
    origemRef.current = origem;
    setAberto(vista);
  };
  const fechar = () => setAberto(null);

  // "Tentar de novo" fica na tela enquanto relê: sem dado, a releitura volta a
  // organização a "pendente", e trocar o erro pelo esqueleto tiraria o botão (e o
  // foco) do lugar. Ao fim, o foco fica no botão (falhou) ou vai para o primeiro
  // botão do resumo (o botão saiu da tela).
  const [relendo, setRelendo] = useState(false);
  const tentarRef = useRef<HTMLButtonElement>(null);
  const focoAposRelerRef = useRef<"tentar" | "resumo" | null>(null);
  const tentarDeNovo = async () => {
    setRelendo(true);
    let voltou = false;
    try {
      const lido = await relerOrganizacao();
      voltou = lido?.data !== undefined;
    } catch {
      // Falhou: o erro continua na tela, com o botão de volta ao normal.
    }
    focoAposRelerRef.current = voltou ? "resumo" : "tentar";
    setRelendo(false);
  };
  useEffect(() => {
    const destino = focoAposRelerRef.current;
    if (relendo || !destino || (destino === "resumo" && !lida)) return;
    focoAposRelerRef.current = null;
    if (!focoSemDono(resumoRef.current)) return;
    const botao = destino === "resumo" ? resumoRef.current?.querySelector<HTMLElement>("button") : tentarRef.current;
    botao?.focus({ preventScroll: true });
  }, [relendo, lida]);

  // Um planejador aberto nunca dá lugar ao esqueleto da seção (a releitura que ele
  // faz ao abrir não fecha o que a pessoa está editando). `data-planejando`: com ele
  // dentro, a seção de Primeiros passos deixa de ser caixa (PrimeirosPassos.module.css),
  // desde a espera, para a tela não pular quando o planejador chega.
  if (aberto) {
    return (
      <div data-testid="seu-crm" data-planejando="">
        <PlanejadorAberto vista={aberto} inicial={modelo} onGuardou={fechar} onCancelar={fechar} />
      </div>
    );
  }

  const carregando = lendoOrganizacao && !relendo;
  // Sem a organização lida (erro, ou a leitura desligada), nem o resumo nem
  // "Planejar": planejar sem saber o que existe gravaria por cima.
  const semLeitura = !carregando && !lida;

  return (
    <div data-testid="seu-crm" ref={resumoRef} aria-busy={carregando ? "true" : undefined}>
      {/* A região viva existe antes do texto, para o leitor de tela anunciar o erro. */}
      <div aria-live="assertive" aria-atomic="true">
        {semLeitura ? (
          <p className="text-sm" data-testid="seu-crm-erro-ao-abrir">
            {ERRO_AO_ABRIR}
          </p>
        ) : null}
      </div>
      {carregando ? (
        <Esqueleto linhas={2} rotulo="Carregando o seu CRM" />
      ) : semLeitura ? (
        <div className={s.botoes} style={{ marginTop: "var(--via-esp-3)" }}>
          <Botao ref={tentarRef} carregando={relendo} onClick={() => void tentarDeNovo()} data-testid="seu-crm-tentar-de-novo">
            Tentar de novo
          </Botao>
        </div>
      ) : modelo ? (
        <Resumo
          modelo={modelo}
          onAjustar={() => abrir("previa", "ajustar")}
          onMudarObjetivo={() => abrir("objetivos", "mudar-objetivo")}
        />
      ) : (
        <div className={s.pilha}>
          <p className={s.texto}>Diga para que a empresa usa o CRM e eu monto o menu e a tela inicial.</p>
          <div className={s.botoes}>
            <Botao variante="contorno" onClick={() => abrir("objetivos", "planejar")} data-testid="seu-crm-planejar">
              Planejar o meu CRM
            </Botao>
          </div>
        </div>
      )}
    </div>
  );
}

function Resumo({ modelo, onAjustar, onMudarObjetivo }: { modelo: ModeloDoCRM; onAjustar: () => void; onMudarObjetivo: () => void }) {
  return (
    <div className={s.pilha}>
      <ul className={s.lista} data-testid="seu-crm-resumo">
        <li>Objetivo principal: {objetivoDe(modelo.principal).titulo}.</li>
        <li>Abre em: {rotuloDaArea(modelo.abre_em)}.</li>
        <li>No menu: {emLista(modelo.areas.map(rotuloDaArea))}.</li>
      </ul>
      <div className={s.botoes}>
        <Botao variante="contorno" onClick={onAjustar} data-testid="seu-crm-ajustar">
          Ajustar
        </Botao>
        <Botao variante="contorno" onClick={onMudarObjetivo} data-testid="seu-crm-mudar-objetivo">
          Mudar o objetivo
        </Botao>
      </div>
    </div>
  );
}

/** O foco está solto (no body) ou dentro do planejador: dá para movê-lo sem tirar a pessoa de outro lugar. */
function focoSemDono(raiz: HTMLElement | null): boolean {
  const ativo = document.activeElement;
  if (!ativo || ativo === document.body || ativo === document.documentElement || !ativo.isConnected) return true;
  return !!raiz && raiz.contains(ativo);
}

/**
 * O planejador aberto. Monta só quando a pessoa pede: o funil atual se lê de
 * novo a cada montagem, e a prévia o mostra sem deixar mexer. A organização
 * também se relê ao abrir: o cache dela não envelhece, e o planejador partiria
 * do modelo desta aba, desfazendo sem aviso o que outro admin guardou depois.
 */
function PlanejadorAberto({
  vista,
  inicial,
  onGuardou,
  onCancelar,
}: {
  vista: Vista;
  inicial: ModeloDoCRM | null;
  onGuardou: () => void;
  onCancelar: () => void;
}) {
  const { user } = useAuth();
  const { data: org, refetch: relerOrganizacao } = useOrganization();
  const funilAtual = useFunilAtual();
  // O planejador lê `inicial` só ao montar: ele espera a releitura e parte do
  // modelo que ela trouxe (o resto da tela recebe a mesma leitura um instante
  // depois, pelo cache). Se ela falhar, abre com o que tem (não trava).
  const [relido, setRelido] = useState<{ modelo: ModeloDoCRM | null } | null>(null);
  useEffect(() => {
    let vivo = true;
    const seguir = (lida: unknown) => {
      if (!vivo) return;
      const linha = (lida as { data?: Record<string, unknown> | null } | undefined)?.data;
      setRelido({ modelo: linha === undefined ? inicial : lerModelo(linha?.crm_model) });
    };
    relerOrganizacao().then(seguir, () => seguir(undefined));
    return () => {
      vivo = false;
    };
    // Só ao abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const guardarModelo = useGuardarModeloDoCRM();
  const [guardando, setGuardando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Trava no mesmo render: dois cliques em "Guardar" gravam uma vez só.
  const gravandoRef = useRef(false);
  const raizRef = useRef<HTMLDivElement>(null);
  const esperaRef = useRef<HTMLDivElement>(null);
  const tentarRef = useRef<HTMLButtonElement>(null);

  // O botão clicado sumiu ao abrir (e "Tentar de novo" some ao reler): o foco não
  // fica no body. Na espera, vai para o contêiner dela; no erro, para "Tentar de
  // novo"; com o planejador na tela, para o título dele.
  const fase = funilAtual.erro ? "erro" : funilAtual.carregando || !relido ? "espera" : "pronto";
  useEffect(() => {
    if (!focoSemDono(raizRef.current)) return;
    if (fase === "espera") {
      esperaRef.current?.focus({ preventScroll: true });
      return;
    }
    if (fase === "erro") {
      tentarRef.current?.focus({ preventScroll: true });
      return;
    }
    const titulo = raizRef.current?.querySelector<HTMLElement>("h1, h2, h3");
    if (!titulo) return;
    if (!titulo.hasAttribute("tabindex")) titulo.setAttribute("tabindex", "-1");
    titulo.focus({ preventScroll: true });
  }, [fase]);

  const guardar = async ({ rascunho }: ResultadoDoPlanejador) => {
    if (gravandoRef.current) return;
    gravandoRef.current = true;
    setGuardando(true);
    setErro(null);
    try {
      await guardarModelo.mutateAsync(fecharModelo(rascunho, user?.id ?? null));
      // Sem aviso de sucesso: o resumo volta já com o modelo novo, e o menu muda junto.
      // O erro fica no planejador, que segue aberto.
      onGuardou();
    } catch (falha) {
      setErro(textoDoErroAoGuardarModelo(falha));
      setGuardando(false);
    } finally {
      gravandoRef.current = false;
    }
  };

  const cancelar = (
    <Botao variante="discreto" onClick={onCancelar} disabled={guardando}>
      Cancelar
    </Botao>
  );

  return (
    <div data-identidade="via" ref={raizRef} className="flex flex-col gap-4">
      {/* A região viva existe antes do texto, para o leitor de tela anunciar o erro ao abrir. */}
      <div aria-live="assertive" aria-atomic="true">
        {funilAtual.erro ? <p className="text-sm">{ERRO_AO_ABRIR}</p> : null}
      </div>

      {fase === "erro" ? (
        <div className="flex flex-wrap gap-2">
          <Botao ref={tentarRef} onClick={funilAtual.reler}>
            Tentar de novo
          </Botao>
          {cancelar}
        </div>
      ) : fase === "espera" ? (
        <div ref={esperaRef} tabIndex={-1} aria-busy="true">
          <Esqueleto forma="bloco" largura="100%" altura={240} raio="card" rotulo="Abrindo o seu CRM" />
        </div>
      ) : (
        <>
          <PlanejadorDoCRM
            setor={org?.business_sector ?? null}
            empresa={org?.name ?? null}
            inicial={relido ? relido.modelo : inicial}
            funil={{ etapas: funilAtual.etapas, editavel: false, motivo: MOTIVO_FUNIL_EM_CONFIGURACOES }}
            vistaInicial={vista}
            lugar="configuracoes"
            rotuloAprovar="Guardar"
            guardando={guardando}
            erro={erro}
            onAprovar={(r) => void guardar(r)}
          />
          <div>{cancelar}</div>
        </>
      )}
    </div>
  );
}
