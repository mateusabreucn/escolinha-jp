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
        Os dados ficam guardados com segurança e só a equipe autorizada da fundação os vê. Dúvidas
        sobre os seus dados? Fale com a coordenação da Escolinha JP:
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
            e aceito receber e-mails da escola.
          </>
        }
      />
    </div>
  );
}
