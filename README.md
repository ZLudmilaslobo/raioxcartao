# Raio-X do Cartão

Página onde qualquer pessoa envia a fatura do próprio cartão de crédito e o **Raio**, o mascote, mostra para onde vai o dinheiro. A página mostra o mês típico, as assinaturas, as compras por impulso, a saúde do cartão, uma auditoria de cobranças e as metas de economia.

**Acesse:** https://zludmilaslobo.github.io/raioxcartao/

## Como funciona

1. A pessoa escolhe ou arrasta as faturas e clica em **Escolher faturas**.
2. O Raio lê a fatura **no navegador da própria pessoa**, de **qualquer banco**:
   - **PDF:** acha cada linha com data, descrição e valor, inclusive em faturas de duas colunas e compras em moeda estrangeira. Também lê vencimento, total, mínimo e final do cartão. Bradesco e BTG Pactual têm leitura dedicada. Quando o banco imprime o total, o Raio confere a soma.
   - **PDF com senha:** o Raio pede a senha do arquivo na hora. Ela só abre o PDF e não fica guardada.
   - **CSV ou OFX:** funciona com qualquer banco.
   - **Se a leitura falhar** (por exemplo, PDF escaneado, que é só imagem): a pessoa pode baixar CSV/OFX (no app do banco) e enviar aqui.
3. Cada envio substitui as faturas anteriores: a análise mostra só as faturas enviadas agora, sem histórico. As faturas não ficam salvas: ao recarregar ou abrir de novo a página, tudo começa do zero (só os ajustes de categoria e metas ficam no navegador).

## Privacidade

- Não existe servidor do Raio. Este repositório tem só a página, sem nenhum dado de ninguém.
- O Raio nunca pede senha do banco nem número completo do cartão.
- A nota de saúde é um diagnóstico do Raio, não um score oficial de crédito.
- Uma suspeita na auditoria é para conferir com o banco, não é prova de fraude.
- Os números são um diagnóstico, não orientação financeira.

## Arquivos

- `index.html`: a página
- `app.js`: análise, gráficos e telas
- `leitor.js`: leitura de PDF de qualquer banco (com leitura dedicada para Bradesco e BTG), CSV e OFX no navegador
- `pdf.min.js` e `pdf.worker.min.js`: [pdf.js](https://mozilla.github.io/pdf.js/) da Mozilla (licença Apache 2.0)
- Fontes Anton e Inter Tight (licença SIL OFL)
- `raio-mascote*.webp`: o mascote Raio
