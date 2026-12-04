# Benchmark do agente de integrações

Cada pasta aqui é um **caso de aceitação** do agente que escreve receitas (`RECEITAS.md`): a documentação de uma ferramenta, do jeito que o cliente entregaria, e a receita que o agente deveria produzir a partir dela.

| Pasta | O que tem | Como é provado |
|---|---|---|
| `gestor-erp/` | `DOCUMENTACAO.md`: API fictícia de um ERP (chave no header, consulta e cadastro de cliente, pedido com idempotência e `409`, erros `422`, seções que a receita não usa). `receita.json`: a receita esperada. | A API existe de verdade na `integration-sandbox` (`/gestor/v1/...`, `integration-sandbox/gestor.ts`). O hard smoke `e2e/hard/receitas.spec.ts` roda a receita contra ela: prévia, Testar, Testar de novo (409), evento real, ERP fora do ar (nova tentativa) e erro definitivo (422). A receita também passa pelo schema e roda com `fetch` falso em `src/lib/receita.test.ts`. |

## Como usar com o agente

1. Dê ao agente **só** a documentação (`DOCUMENTACAO.md`), o contrato (`RECEITAS.md`) e o envelope (`WEBHOOKS.md`). A skill `gerar-receita` (`.claude/skills/gerar-receita/`) é o roteiro.
2. Compare a receita gerada com a esperada. Não precisa ser igual; precisa:
   - autenticar como a documentação manda (`X-Api-Key` no header, segredo com nome de serviço);
   - buscar o cliente antes de criar (a documentação avisa que o ERP não impede duplicado);
   - mandar `valor_unitario` em reais, não em centavos, e `data_emissao` como `AAAA-MM-DD`;
   - usar `Idempotency-Key` e tratar `409` como sucesso;
   - deixar de fora notas fiscais e webhooks do Gestor, que não têm a ver com "negócio ganho vira pedido";
   - trazer um `teste` com dados que criam um registro reconhecível na ferramenta.
3. Troque a `base_url` pela URL da sandbox e rode `npm run test:hard -- receitas` para ver a receita gerada passar nos mesmos cenários.

## Para adicionar um caso

Uma pasta por ferramenta com `DOCUMENTACAO.md` e `receita.json`. Se a ferramenta for real (Tiny, Bling, Pipedrive...), a documentação é a pública e a prova é o botão **Testar** no ambiente do cliente; se for fictícia, ela ganha um simulador na sandbox como o Gestor.
