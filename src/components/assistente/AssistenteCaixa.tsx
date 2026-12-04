import { useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAssistente } from "@/components/assistente/AssistenteContext";
import { AvatarAssistente } from "@/components/conversa/AvatarAssistente";

const EXEMPLOS = [
  "O que ainda falta configurar na minha conta?",
  "Como está meu funil hoje?",
  "Como estão as metas deste mês?",
  "Quem está esperando resposta no WhatsApp?",
  "Como a IA marca reuniões?",
];

/**
 * Entrada da assistente no topo da Central de ajuda: pergunta aqui, responde no painel.
 * O rosto é o mesmo do canto e do onboarding (um padrão só); o anel branco o destaca no navy.
 */
export function AssistenteCaixa() {
  const { abrir } = useAssistente();
  const [texto, setTexto] = useState("");
  const perguntar = (t: string) => { if (t.trim()) { abrir(t.trim()); setTexto(""); } };
  return (
    <section className="rounded-xl p-5" style={{ background: "var(--via-navy)", color: "var(--via-white)" }} data-testid="ajuda-assistente">
      <div className="mb-3 flex items-center gap-2.5">
        <AvatarAssistente tamanho={32} testId="ajuda-rosto" className="shadow-[0_0_0_2px_var(--via-branco)]" />
        {/* O h2 global (src/index.css) é navy e tem 2rem: aqui o título herda o branco da caixa, no tamanho do texto. */}
        <h2 className="text-base font-medium text-inherit">Pergunte à assistente</h2>
      </div>
      <p className="mb-3 text-sm opacity-90">Ela consulta os dados da sua conta (contatos, negócios, funis, metas, conversas, agenda, equipe e números) e os guias da plataforma, e responde com o link da tela. As conversas ficam salvas e dá para copiar a resposta para mandar a alguém.</p>
      <form onSubmit={(e) => { e.preventDefault(); perguntar(texto); }} className="flex gap-2">
        <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ex.: quais negócios estão parados há mais de 7 dias?" className="h-11 bg-white text-foreground" aria-label="Pergunta para a assistente" data-testid="ajuda-assistente-input" />
        <Button type="submit" variant="secondary" className="h-11 gap-1.5" disabled={!texto.trim()}><Send className="h-4 w-4" /> Perguntar</Button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {EXEMPLOS.map((e) => (
          <button key={e} type="button" onClick={() => perguntar(e)} className="rounded-full border border-white/30 px-3 py-1 text-xs hover:bg-white/10">{e}</button>
        ))}
      </div>
    </section>
  );
}
