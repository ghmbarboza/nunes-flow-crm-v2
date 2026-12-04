import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Award, Pencil, Plus, Trash2 } from "lucide-react";
import {
  Aviso, Botao, BotaoLink, CartaoTopo, CONSULTA_DO_CELULAR, EstadoVazio, Selo, Tabela, useMidia,
  type Classes, type ColunaDaTabela,
} from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { channelMeta } from "@/components/whatsapp/ChannelBadge";
import { Confirmar } from "@/components/settings/Confirmar";
import {
  regraPontua, rotuloDoEvento, useDeleteScoringRule, useScoringRules, useToggleScoringRule,
  type ScoringRule,
} from "@/hooks/useLeadScoring";
import { DURACAO_DO_DESTAQUE } from "@/hooks/useResultadoNaLista";
import { CAMINHO_DOS_CONTATOS_POR_PONTUACAO, pontosPorExtenso, variacaoDePontos } from "@/lib/pontuacao";
import { JanelaDaRegra, type RegraSalva } from "./JanelaDaRegra";
import estilos from "./Pontuacao.module.css";

const s = estilos as Classes<"secaoDeLista" | "quando" | "textoDoDetalhe" | "seloNoDetalhe" | "verContatos">;

const ICONE_MENU = "mr-2 h-4 w-4";

/**
 * "Todos os canais" ou o nome do canal gravado. A regra da IA gravada com canal (só por SQL)
 * mostra o canal que tem: é por ele que ela "Ainda não pontua".
 */
function canalNaTela(r: ScoringRule): string {
  return r.channel ? channelMeta(r.channel).label : "Todos os canais";
}

/** Os pontos com o sinal e a palavra, para o celular, onde não há o título da coluna. */
function pontosDaRegra(n: number): string {
  return n > 0 ? `+${pontosPorExtenso(n)}` : pontosPorExtenso(n);
}

const SeloAntigo = () => (
  <Selo tom="areia" compacto>Ainda não pontua</Selo>
);

/**
 * Configurações › Pontuação: as regras que somam ou tiram pontos do contato quando ele
 * manda mensagem, começa uma conversa ou é qualificado pela IA (docs/spec-ux-analises.md,
 * parte B). A regra que não vale hoje (evento que nada dispara, ou a da IA presa a um canal)
 * aparece com "Ainda não pontua".
 */
export default function PontuacaoSettings() {
  const { data: regras, isLoading, error, refetch } = useScoringRules();
  const ligar = useToggleScoringRule();
  const excluirRegra = useDeleteScoringRule();
  const noCelular = useMidia(CONSULTA_DO_CELULAR);

  // A janela nasce de novo a cada abertura (key): o estado vem da regra editada.
  const [janela, setJanela] = useState<{ aberta: boolean; regra: ScoringRule | null; vez: number }>({
    aberta: false,
    regra: null,
    vez: 0,
  });
  // A regra da pergunta fica guardada enquanto a janela fecha: o título não pisca vazio.
  const [excluindo, setExcluindo] = useState<ScoringRule | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  // A regra que acabou de ser salva: a linha dela brilha, sem aviso de sucesso.
  const [salva, setSalva] = useState<RegraSalva | null>(null);

  const lista = regras ?? [];
  // A criada ainda não tem id aqui: evento e canal acham a linha (a dupla não se repete).
  const destaque = salva
    ? (salva.id ?? lista.find((r) => r.event_type === salva.event_type && (r.channel ?? null) === salva.channel)?.id ?? null)
    : null;

  useEffect(() => {
    if (!salva) return;
    const relogio = window.setTimeout(() => setSalva(null), DURACAO_DO_DESTAQUE);
    return () => window.clearTimeout(relogio);
  }, [salva]);

  // "Nova regra" (ou "Criar a primeira regra", quando não sobra nenhuma). Depois de
  // excluir, o foco vai para ele: o "..." que abriu a pergunta saiu da lista com a linha.
  const refDaNova = useRef<HTMLButtonElement>(null);
  const [focarNova, setFocarNova] = useState(false);
  useEffect(() => {
    if (!focarNova || confirmando) return;
    setFocarNova(false);
    refDaNova.current?.focus();
  }, [focarNova, confirmando]);

  const abrir = (regra: ScoringRule | null) => setJanela((j) => ({ aberta: true, regra, vez: j.vez + 1 }));

  // Sem aviso de sucesso: a linha sai da lista. O erro avisa e relança, para a pergunta ficar aberta.
  const excluir = async () => {
    if (!excluindo) return;
    try {
      await excluirRegra.mutateAsync(excluindo.id);
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Não foi possível excluir a regra. Tente de novo.");
      throw e;
    }
    setFocarNova(true);
  };

  // Grava só o ligado: o canal da regra antiga não muda só porque alguém a desligou.
  // O interruptor só muda quando o banco confirma. mutateAsync com try/catch em cada clique:
  // no TanStack v5 o onError do mutate só vale para a última chamada, e a falha de um clique
  // anterior (em outra regra) passaria calada.
  const alternar = async (r: ScoringRule, ativa: boolean) => {
    try {
      await ligar.mutateAsync({ id: r.id, ativa });
    } catch {
      toast.error(`Não foi possível ${ativa ? "ativar" : "desativar"} a regra "${r.label}". Tente de novo.`);
    }
  };

  const interruptor = (r: ScoringRule) => (
    <Switch
      checked={r.is_active}
      onCheckedChange={(v) => void alternar(r, v)}
      aria-label={`Ativar a regra "${r.label}"`}
      data-testid="regra-ativa"
    />
  );

  const colunas: ColunaDaTabela<ScoringRule>[] = [
    { id: "regra", titulo: "Regra", principal: true, celula: (r) => r.label },
    {
      id: "quando",
      titulo: "Quando",
      celula: (r) => (
        <span className={s.quando}>
          {rotuloDoEvento(r.event_type)}
          {!regraPontua(r) ? <SeloAntigo /> : null}
        </span>
      ),
    },
    { id: "canal", titulo: "Canal", celula: canalNaTela },
    { id: "pontos", titulo: "Pontos", numero: true, celula: (r) => variacaoDePontos(r.points) },
    { id: "ativa", titulo: "Ativa", interativa: true, celula: interruptor },
  ];

  const botaoNova = (rotulo: string) => (
    <Botao
      ref={refDaNova}
      tamanho="compacto"
      icone={<Plus size={18} strokeWidth={1.75} />}
      onClick={() => abrir(null)}
      data-testid="regra-nova"
    >
      {rotulo}
    </Botao>
  );

  return (
    <section className={s.secaoDeLista} aria-labelledby="pontuacao-regras-titulo" data-testid="pontuacao-settings">
      <CartaoTopo
        id="pontuacao-regras-titulo"
        nivel={2}
        titulo="Regras"
        apoio="Cada regra soma ou tira pontos do contato quando o evento acontece."
        // Com a lista vazia, a ação é o "Criar a primeira regra" do vazio: um botão principal só.
        acao={!isLoading && !error && lista.length > 0 ? botaoNova("Nova regra") : undefined}
      />

      {error && !regras ? (
        // O testid de erro é o que os e2e procuram para dizer que a tela quebrou.
        <div data-testid="error-state">
          <Aviso
            tom="erro"
            titulo="Não foi possível carregar as regras"
            acao={<Botao variante="contorno" tamanho="compacto" onClick={() => void refetch()}>Tentar de novo</Botao>}
          >
            {error instanceof Error && error.message ? error.message : "Tente de novo em alguns minutos."}
          </Aviso>
        </div>
      ) : (
        <>
          <Tabela<ScoringRule>
            rotulo="Regras da pontuação"
            linhas={lista}
            chave={(r) => r.id}
            colunas={colunas}
            carregando={isLoading}
            destaque={destaque}
            // No celular o interruptor mora no lado do item, e botão dentro de botão não
            // vale: editar fica no "...".
            aoAbrir={noCelular ? undefined : abrir}
            vazio={
              <EstadoVazio
                compacto
                nivelTitulo={3}
                icone={<Award size={20} strokeWidth={1.5} />}
                oQueFalta="Nenhuma regra ainda"
                porQueImporta="Crie uma regra para somar pontos quando o contato manda mensagem, começa uma conversa ou é qualificado pela IA."
                acao={botaoNova("Criar a primeira regra")}
              />
            }
            acoes={(r) => (
              <MenuDaLinha rotulo={`Ações da regra ${r.label}`} testId="regra-acoes">
                <DropdownMenuItem onSelect={() => abrir(r)} data-testid="regra-editar">
                  <Pencil className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                  Editar
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => {
                    setExcluindo(r);
                    setConfirmando(true);
                  }}
                  data-testid="regra-excluir"
                >
                  <Trash2 className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                  Excluir
                </DropdownMenuItem>
              </MenuDaLinha>
            )}
            celular={{
              titulo: (r) => r.label,
              // Os pontos vêm primeiro: as reticências cortam o fim, e o fim é o canal. O selo
              // fica numa linha própria, embaixo, para não roubar espaço do detalhe.
              detalhe: (r) => (
                <>
                  <span className={s.textoDoDetalhe}>
                    {`${pontosDaRegra(r.points)} · ${rotuloDoEvento(r.event_type)} · ${canalNaTela(r)}`}
                  </span>
                  {!regraPontua(r) ? (
                    <span className={s.seloNoDetalhe}>
                      <SeloAntigo />
                    </span>
                  ) : null}
                </>
              ),
              lado: interruptor,
            }}
            atributosDaLinha={() => ({ "data-testid": "regra-linha" })}
          />
          <BotaoLink
            to={CAMINHO_DOS_CONTATOS_POR_PONTUACAO}
            variante="discreto"
            tamanho="compacto"
            iconeDepois={<ArrowRight size={16} strokeWidth={1.5} />}
            className={s.verContatos}
            data-testid="regra-ver-contatos"
          >
            Ver os contatos pela pontuação
          </BotaoLink>
        </>
      )}

      <JanelaDaRegra
        key={janela.vez}
        open={janela.aberta}
        onOpenChange={(aberta) => setJanela((j) => ({ ...j, aberta }))}
        regra={janela.regra}
        regras={lista}
        aoSalvar={setSalva}
      />

      <Confirmar
        aberto={confirmando}
        titulo={`Excluir a regra "${excluindo?.label ?? ""}"?`}
        descricao="Os contatos ficam com os pontos que já ganharam. A regra para de somar a partir de agora."
        acao="Excluir regra"
        aoConfirmar={excluir}
        aoFechar={() => setConfirmando(false)}
        testId="regra-excluir-confirmar"
      />
    </section>
  );
}
