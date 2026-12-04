import { useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, CalendarClock, Pencil, Plus, StickyNote, TrendingUp } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ErrorState } from "@/components/ErrorState";
import { AreaTexto, Botao, BotaoLink, CabecalhoDaTela, Cartao, Esqueleto, Pagina } from "@/components/via";
import { StatusDoContato } from "@/components/contacts/StatusDoContato";
import { nomeDoContato } from "@/components/contacts/contato";
import { ContactFormDialog } from "@/components/contacts/ContactFormDialog";
import { ContactTimeline } from "@/components/contacts/ContactTimeline";
import { ScheduleMessageDialog } from "@/components/contacts/ScheduleMessageDialog";
import { ScheduledMessagesCard } from "@/components/contacts/ScheduledMessagesCard";
import { ContactMemoryCard } from "@/components/contacts/ContactMemoryCard";
import { PontuacaoDoContato } from "@/components/contacts/PontuacaoDoContato";
import { ActivityFormDialog } from "@/components/activities/ActivityFormDialog";
import { DealFormDialog } from "@/components/deals/DealFormDialog";
import { CONTACT_STATUS_LABEL, useContact } from "@/hooks/useContacts";
import { useCreateActivity } from "@/hooks/useActivities";
import { pontosPorExtenso } from "@/lib/pontuacao";

const ordem = (n: number) => ({ "--via-ordem": n }) as CSSProperties;
const ICONE = { size: 16, strokeWidth: 1.5 } as const;

function VoltarParaContatos() {
  return (
    <BotaoLink
      to="/contacts"
      variante="discreto"
      tamanho="compacto"
      icone={<ArrowLeft size={18} strokeWidth={1.5} />}
      // A margem negativa igual ao recuo do botão alinha o ícone com o título.
      className="-ml-[var(--via-esp-4)] justify-self-start"
    >
      Contatos
    </BotaoLink>
  );
}

/**
 * Ficha do contato (/contacts/:id): cabeçalho com os dados-chave e o histórico
 * cronológico completo. Tudo o que aconteceu com o lead fica num lugar só.
 *
 * Anotações são activities.type = 'note': nenhum schema novo, e elas já entram
 * na timeline do deal e nos filtros de /activities de graça.
 */
export default function ContactDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: contato, isLoading, error, refetch } = useContact(id ?? null);
  const criarAtividade = useCreateActivity();

  const [editOpen, setEditOpen] = useState(false);
  const [notaAberta, setNotaAberta] = useState(false);
  const [textoNota, setTextoNota] = useState("");
  const [atividadeOpen, setAtividadeOpen] = useState(false);
  const [negocioOpen, setNegocioOpen] = useState(false);
  const [agendarOpen, setAgendarOpen] = useState(false);

  // Sem aviso de sucesso: a anotação aparece no histórico logo abaixo. O erro continua avisando.
  const salvarNota = async () => {
    if (!id || !textoNota.trim()) return;
    try {
      await criarAtividade.mutateAsync({
        type: "note",
        title: "Anotação",
        body: textoNota.trim(),
        contact_id: id,
      });
      setTextoNota("");
      setNotaAberta(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar a anotação.");
    }
  };

  if (isLoading) {
    return (
      <AppShell>
        <Pagina>
          <div className="grid gap-4" role="status">
            <span className="sr-only">Carregando o contato</span>
            <Esqueleto forma="bloco" altura={64} raio="item" />
            <Esqueleto forma="bloco" altura={256} raio="item" />
          </div>
        </Pagina>
      </AppShell>
    );
  }

  if (error || !contato) {
    return (
      <AppShell>
        <Pagina>
          <VoltarParaContatos />
          {error ? (
            <ErrorState
              error={error}
              action={<Botao variante="contorno" tamanho="compacto" onClick={() => refetch()}>Tentar de novo</Botao>}
            />
          ) : (
            <p className="py-8 text-center text-sm" style={{ color: "var(--via-tinta-3)" }}>
              Contato não encontrado. Ele pode ter sido excluído ou mesclado em outro.
            </p>
          )}
        </Pagina>
      </AppShell>
    );
  }

  const nome = nomeDoContato(contato);
  const vincularEmpresa = (
    <button
      type="button"
      className="font-medium underline underline-offset-2"
      style={{ color: "var(--via-tinta)" }}
      onClick={() => setEditOpen(true)}
    >
      Vincular empresa
    </button>
  );

  return (
    <AppShell>
      <Pagina>
        <VoltarParaContatos />
        {/* Só o nome e o resumo ficam mascarados: os botões, fora da máscara, chegam à
            telemetria com o rótulo. */}
        <div data-via-mask className="contents">
          <CabecalhoDaTela
            titulo={nome}
            testIdTitulo="contact-detail-nome"
            resumo={`${contato.company?.name ?? "Sem empresa"} · ${CONTACT_STATUS_LABEL[contato.status]}`}
          />
        </div>
        <div className="flex w-full flex-wrap gap-2" data-testid="contact-acoes" data-entrada style={ordem(1)}>
          <Botao
            variante="contorno"
            tamanho="compacto"
            icone={<Pencil {...ICONE} />}
            onClick={() => setEditOpen(true)}
            data-testid="contact-editar"
          >
            Editar
          </Botao>
          <Botao
            variante="contorno"
            tamanho="compacto"
            icone={<StickyNote {...ICONE} />}
            onClick={() => setNotaAberta((v) => !v)}
            aria-expanded={notaAberta}
            data-testid="contact-nova-anotacao"
          >
            Anotação
          </Botao>
          {/* Um botão só: "Atividade" e "Tarefa" abriam o mesmo formulário, e o tipo já vem
              em "Tarefa". Dois caminhos para a mesma tela confundiam. */}
          <Botao
            variante="contorno"
            tamanho="compacto"
            icone={<Plus {...ICONE} />}
            onClick={() => setAtividadeOpen(true)}
            data-testid="contact-nova-atividade"
          >
            Atividade
          </Botao>
          {/* Criar negócio a partir do contato: antes era preciso decorar o nome e procurá-lo em Negócios. */}
          <Botao
            variante="contorno"
            tamanho="compacto"
            icone={<TrendingUp {...ICONE} />}
            onClick={() => setNegocioOpen(true)}
            data-testid="contact-novo-negocio"
          >
            Negócio
          </Botao>
          <Botao
            variante="contorno"
            tamanho="compacto"
            icone={<CalendarClock {...ICONE} />}
            onClick={() => setAgendarOpen(true)}
            data-testid="contact-agendar-mensagem"
          >
            Agendar mensagem
          </Botao>
        </div>

        {/* Os dados de contato. No celular o resumo do cabeçalho sai: o status e a empresa vêm para cá. */}
        <dl
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"
          style={{ color: "var(--via-tinta-2)", ...ordem(2) }}
          data-via-mask
          data-entrada
          data-testid="contact-dados"
        >
          <div className="sm:hidden">
            <dt className="sr-only">Status</dt>
            <dd><StatusDoContato status={contato.status} ponto /></dd>
          </div>
          {contato.company ? (
            <div className="sm:hidden">
              <dt className="sr-only">Empresa</dt>
              <dd>{contato.company.name}</dd>
            </div>
          ) : (
            // Lead sem empresa é estado legítimo: diz isso em texto e oferece o vínculo.
            <div className="flex flex-wrap items-center gap-x-2">
              <dt className="sr-only">Empresa</dt>
              <dd>Sem empresa vinculada</dd>
              <dd>{vincularEmpresa}</dd>
            </div>
          )}
          {/* "82 pontos" já diz o que é: o rótulo fica só para o leitor de tela. */}
          <div>
            <dt className="sr-only">Pontuação</dt>
            <dd className="tabular-nums" style={{ color: "var(--via-tinta)" }} data-testid="contact-dados-pontuacao">
              {pontosPorExtenso(contato.lead_score)}
            </dd>
          </div>
          {contato.email ? (
            <div>
              <dt className="sr-only">E-mail</dt>
              <dd>{contato.email}</dd>
            </div>
          ) : null}
          {contato.phone ? (
            <div>
              <dt className="sr-only">Telefone</dt>
              <dd className="tabular-nums">{contato.phone}</dd>
            </div>
          ) : null}
          {contato.whatsapp_phone && contato.whatsapp_phone !== contato.phone ? (
            <div className="flex gap-1">
              <dt>WhatsApp</dt>
              <dd className="tabular-nums">{contato.whatsapp_phone}</dd>
            </div>
          ) : null}
        </dl>

        {notaAberta && (
          <Cartao recheio="compacto" data-testid="contact-anotacao">
            <div className="grid gap-3">
              <AreaTexto
                id="nova-anotacao"
                rotulo="Nova anotação"
                dica="Fica visível para todos que acessam este contato."
                value={textoNota}
                onChange={(e) => setTextoNota(e.target.value)}
                linhas={3}
                autoFocus
                data-testid="contact-anotacao-texto"
              />
              <div className="flex flex-wrap gap-2">
                <Botao
                  tamanho="compacto"
                  onClick={salvarNota}
                  carregando={criarAtividade.isPending}
                  disabled={!textoNota.trim()}
                  data-testid="contact-anotacao-salvar"
                >
                  Salvar anotação
                </Botao>
                <Botao
                  variante="contorno"
                  tamanho="compacto"
                  onClick={() => {
                    setNotaAberta(false);
                    setTextoNota("");
                  }}
                >
                  Cancelar
                </Botao>
              </div>
            </div>
          </Cartao>
        )}

        <div className="grid gap-5" data-entrada style={ordem(2)}>
          <ContactMemoryCard contactId={contato.id} />
          {/* A key zera o "Ver mais" ao trocar de ficha sem sair da página. */}
          <PontuacaoDoContato key={contato.id} contatoId={contato.id} total={contato.lead_score} />
          <ScheduledMessagesCard contactId={contato.id} />
          <ContactTimeline contactId={contato.id} />
        </div>
      </Pagina>

      <ContactFormDialog open={editOpen} onOpenChange={setEditOpen} contact={contato} />
      <DealFormDialog
        open={negocioOpen}
        onOpenChange={setNegocioOpen}
        defaultContactId={contato.id}
        defaultTitle={[contato.first_name, contato.last_name].filter(Boolean).join(" ")}
      />
      <ActivityFormDialog
        open={atividadeOpen}
        onOpenChange={setAtividadeOpen}
        presets={{ contactId: contato.id }}
        hideLinks
      />
      {/* A auditoria de 2026-07-31 pegou o botão sem efeito: o estado ligava,
          mas o dialog nunca era montado. */}
      <ScheduleMessageDialog
        open={agendarOpen}
        onOpenChange={setAgendarOpen}
        contactId={contato.id}
      />
    </AppShell>
  );
}
