import { getPublicSiteUrl } from '@/features/site/site-url';
import { CheckboxField } from './fields';
import { FoundationContact } from './foundation-contact';

const LINK_CLASS =
  'font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/** Single required agreement covering terms of use, privacy policy and emails. */
export function ConsentsSection() {
  const siteBase = getPublicSiteUrl().replace(/\/+$/, '');
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Guardamos os seus dados com cuidado. Cada pessoa vê só o que o seu perfil permite: a
        coordenação, os treinadores do atleta (sem dados socioeconômicos), o próprio atleta e os
        responsáveis. Veja os detalhes na Política de Privacidade. Dúvidas sobre os seus dados? Fale
        com a coordenação da Escolinha JP:
      </p>
      <FoundationContact />
      <CheckboxField
        name="agreementAccepted"
        label={
          <>
            Li e concordo com os{' '}
            <a
              href={`${siteBase}/termos`}
              target="_blank"
              rel="noopener noreferrer"
              className={LINK_CLASS}
            >
              Termos de Uso
            </a>{' '}
            e a{' '}
            <a
              href={`${siteBase}/privacidade`}
              target="_blank"
              rel="noopener noreferrer"
              className={LINK_CLASS}
            >
              Política de Privacidade
            </a>{' '}
            e sei que vou receber e-mails de serviço da escola.
          </>
        }
      />
    </div>
  );
}
