/* eslint-disable @next/next/no-img-element */
/**
 * Marca da Dua: logo preta no tema claro, branca no escuro.
 * Arquivos em public/brand.
 */
export function BrandLogo({ iconOnly = false, className = "" }: { iconOnly?: boolean; className?: string }) {
  if (iconOnly) {
    return <img src="/favicon.svg" alt="Dua CRM" className={`h-8 w-8 rounded-xl shrink-0 ${className}`} />;
  }
  return (
    <span className={`inline-flex items-center ${className}`}>
      <img src="/brand/logo-dua-crm-preto.png" alt="dua.crm" className="h-7 w-auto shrink-0 dark:hidden" />
      <img src="/brand/logo-dua-crm-branco.png" alt="dua.crm" className="hidden h-7 w-auto shrink-0 dark:block" />
    </span>
  );
}
