export type BriefingService = "SOCIAL_MEDIA" | "PAID_TRAFFIC";
export type BriefingBlock = "marca" | "social" | "trafego";
export type BriefingAnswer = string | string[] | { handle: string; confirmed?: boolean }[];
export type BriefingAnswers = Record<string, BriefingAnswer>;

export interface BriefingQuestion {
  key: string;
  block: BriefingBlock;
  title: string;
  hint?: string;
  kind: "text" | "textarea" | "single" | "multi" | "brands";
  options?: string[];
  max?: number;
  required?: boolean;
  showIf?: { key: string; equals?: string; includes?: string; notIncludes?: string };
}

export const BLOCK_LABEL: Record<BriefingBlock, string> = {
  marca: "Marca e negócio",
  social: "Rede social",
  trafego: "Tráfego pago",
};

export const SERVICE_LABEL: Record<BriefingService, string> = {
  SOCIAL_MEDIA: "Rede social",
  PAID_TRAFFIC: "Tráfego pago",
};

const PERCEPTION = [
  "Elegante", "Sofisticada", "Acessível", "Moderna", "Clássica", "Jovem", "Descontraída",
  "Divertida", "Criativa", "Minimalista", "Colorida", "Delicada", "Forte", "Feminina",
  "Sustentável", "Artesanal", "Exclusiva", "Premium", "Custo-benefício", "Acolhedora",
  "Inspiradora", "Autêntica",
];

export const BRIEFING_QUESTIONS: BriefingQuestion[] = [
  { key: "servicos", block: "marca", kind: "multi", required: true, title: "Quais serviços você fechou com a Dua?", hint: "Pode escolher os dois. O formulário muda conforme a sua escolha.", options: ["Rede social", "Tráfego pago"] },
  { key: "significado_nome", block: "marca", kind: "textarea", required: true, title: "O nome da sua marca tem algum significado?", hint: "Se tiver, conta para a gente. Se não tiver, pode escrever isso também." },
  { key: "redes_sociais", block: "marca", kind: "textarea", required: true, title: "Quais são as redes sociais da marca?", hint: "Instagram, TikTok e outras contas que você utiliza. Se tiver mais de uma conta, informa também." },
  { key: "loja_fisica", block: "marca", kind: "single", required: true, title: "Sua marca possui loja física?", options: ["Sim", "Não"] },
  { key: "loja_fisica_detalhes", block: "marca", kind: "textarea", required: true, title: "Quais são os endereços e horários das lojas?", showIf: { key: "loja_fisica", equals: "Sim" } },
  { key: "loja_virtual", block: "marca", kind: "single", required: true, title: "Sua marca possui loja virtual?", options: ["Sim", "Não"] },
  { key: "loja_virtual_link", block: "marca", kind: "text", required: true, title: "Qual é o link da loja virtual?", showIf: { key: "loja_virtual", equals: "Sim" } },
  { key: "atacado", block: "marca", kind: "single", required: true, title: "Sua marca vende no atacado?", options: ["Sim", "Não"] },
  { key: "atacado_detalhes", block: "marca", kind: "textarea", required: true, title: "Como outras lojas compram no atacado?", hint: "Contato de WhatsApp, pedido mínimo, grade fechada e outras informações necessárias.", showIf: { key: "atacado", equals: "Sim" } },
  { key: "descricao_marca", block: "marca", kind: "textarea", required: true, title: "Com suas palavras, descreva sua marca", hint: "O que ela vende, o que ela é e como ela se diferencia das outras marcas." },
  { key: "concorrentes", block: "marca", kind: "brands", title: "Quem são seus concorrentes?", hint: "Informe o @ do Instagram. A gente confirma visualmente cada marca." },
  { key: "referencias_marca", block: "marca", kind: "brands", title: "Quais marcas você admira e se inspira?", hint: "Informe o @ do Instagram. A gente confirma visualmente cada marca." },
  { key: "diferenciais", block: "marca", kind: "textarea", required: true, title: "Quais são os diferenciais da sua marca em relação aos concorrentes?" },
  { key: "estrategias", block: "marca", kind: "multi", required: true, title: "Quais estratégias de vendas e marketing você já utiliza?", hint: "Pode escolher mais de uma.", options: ["Anúncios pagos", "Influencers e parcerias", "Promoções e descontos", "Lives de vendas", "E-mail marketing", "WhatsApp marketing", "Outra", "Nenhuma por enquanto"] },
  { key: "estrategias_impedimento", block: "marca", kind: "textarea", title: "O que te impede de utilizar estratégias de vendas e marketing hoje?", showIf: { key: "estrategias", includes: "Nenhuma por enquanto" } },
  { key: "publico_alvo", block: "marca", kind: "textarea", required: true, title: "Qual é o público-alvo da sua marca?", hint: "Idade, gênero, classe social, estilo de vida e o que mais ajudar a gente a conhecer quem compra." },
  { key: "publico_desejos", block: "marca", kind: "textarea", required: true, title: "Quais são os principais desejos e necessidades do seu público?" },
  { key: "publico_problemas", block: "marca", kind: "textarea", required: true, title: "Quais são os principais problemas e dificuldades do seu público?", hint: "Exemplo: dificuldade para encontrar roupas que sirvam, falta de tempo para ir à loja física." },
  { key: "categorias_produtos", block: "marca", kind: "textarea", required: true, title: "Quais são as principais categorias de produtos que sua marca vende?" },
  { key: "preco_ticket", block: "marca", kind: "textarea", required: true, title: "Qual é a faixa de preço e o ticket médio dos produtos?" },
  { key: "colecoes", block: "marca", kind: "single", required: true, title: "Sua marca trabalha com coleções?", options: ["Sim", "Não"] },
  { key: "frequencia_lancamentos", block: "marca", kind: "textarea", required: true, title: "Com qual frequência sua marca lança novos produtos ou coleções?" },
  { key: "identidade_visual", block: "marca", kind: "textarea", title: "Sua marca possui identidade visual definida?", hint: "Logo, cores, fontes e manual de marca. Conta o que já existe e onde está." },
  { key: "percepcao", block: "marca", kind: "multi", required: true, max: 5, title: "Como você quer que sua marca seja percebida?", hint: "Escolha até 5 opções que mais combinam com a marca.", options: PERCEPTION },
  { key: "percepcao_descricao", block: "marca", kind: "textarea", required: true, title: "Descreva com suas palavras como você quer que sua marca seja percebida" },
  { key: "valores", block: "marca", kind: "textarea", required: true, title: "Quais são os principais valores da sua marca?" },
  { key: "datas_importantes", block: "marca", kind: "textarea", title: "Existem datas importantes para considerar no planejamento?", hint: "Aniversário da marca, lançamentos, eventos e outras datas." },
  { key: "meta_90_dias", block: "marca", kind: "textarea", required: true, title: "Qual é a meta dos próximos 90 dias e a maior dificuldade hoje?" },
  { key: "aprovacao", block: "marca", kind: "textarea", required: true, title: "Quem aprova o trabalho e em quanto tempo costuma aprovar?" },
  { key: "espaco_livre", block: "marca", kind: "textarea", title: "Espaço livre", hint: "Acrescente qualquer informação que você julgar importante." },

  { key: "social_tom_voz", block: "social", kind: "multi", required: true, max: 5, title: "Qual é o tom de voz da marca nas redes sociais?", hint: "Escolha até 5 opções que mais combinam.", options: PERCEPTION },
  { key: "social_tom_descricao", block: "social", kind: "textarea", required: true, title: "Descreva com suas palavras o tom de voz da marca" },
  { key: "social_objetivos", block: "social", kind: "textarea", required: true, title: "Quais são os principais objetivos da marca com o trabalho de social media?" },
  { key: "social_expectativas", block: "social", kind: "textarea", required: true, title: "Quais são suas expectativas em relação ao nosso trabalho?" },
  { key: "social_nao_abordar", block: "social", kind: "textarea", title: "Existe algum assunto que você não quer que seja abordado nas redes sociais da marca?" },
  { key: "social_quem_aparece", block: "social", kind: "multi", required: true, title: "Quem aparece nos conteúdos?", hint: "Pode escolher mais de uma opção.", options: ["A dona", "A equipe", "Modelos", "Clientes", "Ninguém ainda"] },
  { key: "social_captacao", block: "social", kind: "textarea", required: true, title: "Como é a rotina de captação de conteúdo?", hint: "Quem grava, onde grava e com qual frequência é possível gravar." },
  { key: "social_produtos_prioritarios", block: "social", kind: "textarea", required: true, title: "Quais produtos e categorias são prioritários no conteúdo?" },
  { key: "social_formatos", block: "social", kind: "multi", title: "Quais formatos já funcionaram ou você quer testar?", hint: "Pode escolher mais de uma opção.", options: ["Provador", "GRWM", "Bastidores", "Lives", "Carrossel", "Reels de produto", "Depoimentos", "Outro"] },
  { key: "social_referencias", block: "social", kind: "brands", title: "Quais referências de conteúdo você admira?", hint: "Informe o @ do Instagram. A gente confirma visualmente cada marca." },
  { key: "social_materiais", block: "social", kind: "textarea", title: "Quais materiais estão disponíveis?", hint: "Fotos, vídeos, logo, manual de marca e acesso ao Drive. Não envie senhas por aqui." },

  { key: "trafego_objetivo", block: "trafego", kind: "single", required: true, title: "Qual é o objetivo principal do tráfego pago?", options: ["Venda no site", "Venda no WhatsApp", "Visita à loja", "Geração de leads"] },
  { key: "trafego_verba", block: "trafego", kind: "textarea", required: true, title: "Qual é a verba mensal de anúncios e quem aprova aumento de verba?" },
  { key: "trafego_historico", block: "trafego", kind: "textarea", title: "Você já anuncia ou já anunciou antes?", hint: "Onde anunciou, quanto investiu e qual resultado percebeu." },
  { key: "trafego_site", block: "trafego", kind: "textarea", title: "Como está o site para receber anúncios?", hint: "Plataforma, link, pixel instalado e catálogo conectado." },
  { key: "trafego_whatsapp", block: "trafego", kind: "textarea", title: "Como funciona o WhatsApp de vendas?", hint: "Número, quem atende, horário e tempo médio de resposta." },
  { key: "trafego_regiao", block: "trafego", kind: "textarea", required: true, title: "Qual é a região de venda dos anúncios?", hint: "Cidade, estado, Brasil todo ou raio ao redor da loja." },
  { key: "trafego_produtos", block: "trafego", kind: "textarea", required: true, title: "Quais produtos têm maior margem e estoque para escalar?" },
  { key: "trafego_economia", block: "trafego", kind: "textarea", title: "Ticket médio, margem aproximada e custo máximo aceitável por venda", hint: "Responda o que você souber. Isso ajuda a decidir quanto dá para investir por venda." },
  { key: "trafego_condicoes", block: "trafego", kind: "textarea", title: "Quais condições comerciais estão ativas?", hint: "Promoções, cupons, frete grátis, parcelamento e outras condições." },
  { key: "trafego_acessos", block: "trafego", kind: "multi", title: "Quais acessos já foram concedidos para a Dua?", hint: "Marque só o que já foi liberado. Nunca envie senha neste formulário.", options: ["Gerenciador de Negócios", "Conta de anúncios", "Instagram", "Catálogo", "Pixel", "Ainda não liberei"] },
  { key: "trafego_ids", block: "trafego", kind: "textarea", title: "Quais são os IDs dos ativos de anúncios?", hint: "BM, conta de anúncios, catálogo e pixel, se você souber. Só IDs, sem senha." },
  { key: "trafego_restricoes", block: "trafego", kind: "textarea", title: "Existem restrições para anunciar?", hint: "Produtos que não pode anunciar e promessas que não pode fazer." },
  { key: "trafego_meta", block: "trafego", kind: "textarea", required: true, title: "Qual é a meta de faturamento com tráfego nos próximos 90 dias?" },
];

export function servicesFromAnswers(answers: BriefingAnswers, fallback: BriefingService[]): BriefingService[] {
  const selected = Array.isArray(answers.servicos)
    ? answers.servicos.filter((item): item is string => typeof item === "string")
    : [];
  if (selected.length === 0) return fallback;
  const out: BriefingService[] = [];
  if (selected.includes("Rede social")) out.push("SOCIAL_MEDIA");
  if (selected.includes("Tráfego pago")) out.push("PAID_TRAFFIC");
  return out.length ? out : fallback;
}

export function visibleQuestions(answers: BriefingAnswers, services: BriefingService[]): BriefingQuestion[] {
  return BRIEFING_QUESTIONS.filter((q) => {
    if (q.block === "social" && !services.includes("SOCIAL_MEDIA")) return false;
    if (q.block === "trafego" && !services.includes("PAID_TRAFFIC")) return false;
    if (!q.showIf) return true;
    const value = answers[q.showIf.key];
    if (q.showIf.equals) return value === q.showIf.equals;
    if (q.showIf.includes) return Array.isArray(value) && value.some((item) => item === q.showIf?.includes);
    if (q.showIf.notIncludes) return !(Array.isArray(value) && value.some((item) => item === q.showIf?.notIncludes));
    return true;
  });
}

export function formatAnswer(value: BriefingAnswer | undefined): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value.map((item) => typeof item === "string" ? item : `@${item.handle}${item.confirmed ? " (confirmado)" : " (não confirmado)"}`).join(", ");
}

export interface BriefingScreen {
  id: string;
  block: BriefingBlock;
  title: string;
  hint: string;
  keys: string[];
}

/**
 * Telas agrupadas: as chaves de resposta não mudam, então rascunhos e
 * briefings já criados continuam compatíveis. Só muda quantas perguntas
 * aparecem juntas em cada tela.
 */
export const BRIEFING_SCREENS: BriefingScreen[] = [
  { id: "inicio", block: "marca", title: "Para começar", hint: "O que você fechou e a história por trás do nome da marca.", keys: ["servicos", "significado_nome"] },
  { id: "marca", block: "marca", title: "Sua marca em poucas palavras", hint: "O que ela é e o que faz ela ser diferente.", keys: ["descricao_marca", "diferenciais"] },
  { id: "canais-loja", block: "marca", title: "Onde a marca está", hint: "Redes sociais e loja física, se tiver.", keys: ["redes_sociais", "loja_fisica", "loja_fisica_detalhes"] },
  { id: "canais-venda", block: "marca", title: "Como a marca vende", hint: "Loja virtual e atacado, se fizerem parte do negócio.", keys: ["loja_virtual", "loja_virtual_link", "atacado", "atacado_detalhes"] },
  { id: "referencias", block: "marca", title: "Concorrentes e referências", hint: "Quem disputa o mesmo cliente e quem inspira a marca.", keys: ["concorrentes", "referencias_marca"] },
  { id: "estrategias", block: "marca", title: "O que já foi tentado", hint: "Estratégias que a marca já usa hoje.", keys: ["estrategias", "estrategias_impedimento"] },
  { id: "publico", block: "marca", title: "Quem compra da marca", hint: "Público, desejos e dificuldades de quem compra.", keys: ["publico_alvo", "publico_desejos", "publico_problemas"] },
  { id: "produtos", block: "marca", title: "Produtos e preços", hint: "Categorias, faixa de preço e ritmo de lançamento.", keys: ["categorias_produtos", "preco_ticket", "colecoes", "frequencia_lancamentos"] },
  { id: "identidade", block: "marca", title: "Identidade e valores", hint: "O que já existe de identidade visual e no que a marca acredita.", keys: ["identidade_visual", "valores"] },
  { id: "percepcao", block: "marca", title: "Como a marca quer ser vista", hint: "Escolha as opções e complete com suas palavras.", keys: ["percepcao", "percepcao_descricao"] },
  { id: "metas", block: "marca", title: "Metas e combinados", hint: "Datas, meta dos próximos 90 dias e como aprova o trabalho.", keys: ["datas_importantes", "meta_90_dias", "aprovacao", "espaco_livre"] },

  { id: "social-tom", block: "social", title: "Tom de voz", hint: "Como a marca fala nas redes sociais.", keys: ["social_tom_voz", "social_tom_descricao"] },
  { id: "social-objetivos", block: "social", title: "Objetivos do conteúdo", hint: "O que você espera do trabalho de rede social.", keys: ["social_objetivos", "social_expectativas"] },
  { id: "social-limites", block: "social", title: "Limites e quem aparece", hint: "O que evitar e quem pode aparecer nos conteúdos.", keys: ["social_nao_abordar", "social_quem_aparece"] },
  { id: "social-captacao", block: "social", title: "Captação e prioridades", hint: "Rotina de gravação e produtos que merecem destaque.", keys: ["social_captacao", "social_produtos_prioritarios"] },
  { id: "social-formatos", block: "social", title: "Formatos e materiais", hint: "O que testar, referências e materiais disponíveis.", keys: ["social_formatos", "social_referencias", "social_materiais"] },

  { id: "trafego-objetivo", block: "trafego", title: "Objetivo e verba", hint: "Para onde o anúncio leva e quanto dá para investir.", keys: ["trafego_objetivo", "trafego_verba"] },
  { id: "trafego-historico-site", block: "trafego", title: "Histórico e site", hint: "O que já foi anunciado e como está a loja virtual.", keys: ["trafego_historico", "trafego_site"] },
  { id: "trafego-atendimento", block: "trafego", title: "Atendimento e região", hint: "WhatsApp de vendas e onde os anúncios vão rodar.", keys: ["trafego_whatsapp", "trafego_regiao"] },
  { id: "trafego-produtos", block: "trafego", title: "Produtos e margem", hint: "O que escalar, margem e condições comerciais.", keys: ["trafego_produtos", "trafego_economia", "trafego_condicoes"] },
  { id: "trafego-acessos", block: "trafego", title: "Acessos e meta", hint: "Acessos liberados, IDs, restrições e meta de faturamento.", keys: ["trafego_acessos", "trafego_ids", "trafego_restricoes", "trafego_meta"] },
];

export interface VisibleBriefingScreen extends BriefingScreen {
  questions: BriefingQuestion[];
}

export function visibleScreens(answers: BriefingAnswers, services: BriefingService[]): VisibleBriefingScreen[] {
  const visible = new Map(visibleQuestions(answers, services).map((q) => [q.key, q]));
  return BRIEFING_SCREENS
    .map((screen) => ({
      ...screen,
      questions: screen.keys.flatMap((key) => {
        const question = visible.get(key);
        return question ? [question] : [];
      }),
    }))
    .filter((screen) => screen.questions.length > 0);
}
