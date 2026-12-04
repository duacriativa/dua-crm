# Ideias / próximos passos

## Pra amanhã (05/12/2026): branding no caminho "Estou começando" dos bots iniciais

**Ideia:** além de marketing, a Dua faz logo, identidade visual, site etc. Quem diz que está começando
muitas vezes ainda não tem nada disso pronto. Então, logo que a pessoa toca em **"Estou começando"**,
o bot já pergunta se ela tem essas coisas prontas e, se não tiver, oferece o serviço. É um passo
**antes** de entrar no plano completo.

**Onde mexer:** `packages/frontend/src/components/bots/bot-api.ts`, função `qualifySteps()`, ramo
`nova` (logo depois do `add_tag "marca nova"`, antes ou junto da pergunta `produto`). Esse roteiro
vale para os dois bots iniciais (formulário do site e quem chama direto no WhatsApp).

**Esboço (a decidir amanhã):**
- Pergunta com botões, tipo: "Você já tem logo, identidade visual e site prontos?"
  - "Já tenho tudo" → segue o fluxo atual (`produto`).
  - "Tenho só uma parte" / "Ainda não tenho" → tag (ex.: `precisa de branding`), mensagem curta
    oferecendo o serviço da Dua e depois segue para o convite da call com o Daniel.
- Incluir a resposta no aviso final para o Daniel (`{{respostas}}` já traz tudo).
- Pontos em aberto: se a oferta de branding leva para a mesma call ou para outro link/responsável;
  quais itens perguntar (logo, ID visual, site, embalagem?); atualizar `automation-steps.spec.ts`.
