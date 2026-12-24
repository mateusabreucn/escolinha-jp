/** The foundation's contact, in one place until the settings of M9 hold it. */
export const FOUNDATION_CONTACT = {
  phoneDisplay: '(64) 99273-7883',
  whatsappUrl: 'https://wa.me/5564992737883',
  email: 'escolinhadeatletismojp@gmail.com',
  address: 'Rua 24 esq. c/ Av. 77, nº 636, Bairro Martins, CEP 75904-105, Rio Verde - GO',
} as const;

const LINK_CLASS =
  'inline-flex min-h-11 items-center break-all font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

/** How to reach the foundation: WhatsApp and phone, e-mail and address. */
export function FoundationContact() {
  return (
    <section aria-label="Contato da fundação" className="flex flex-col text-sm">
      <p className="font-semibold">Fale com a fundação</p>
      <p className="flex flex-wrap items-center gap-x-2">
        <span>WhatsApp e telefone:</span>
        <a href={FOUNDATION_CONTACT.whatsappUrl} className={LINK_CLASS}>
          {FOUNDATION_CONTACT.phoneDisplay}
        </a>
      </p>
      <p className="flex flex-wrap items-center gap-x-2">
        <span>E-mail:</span>
        <a href={`mailto:${FOUNDATION_CONTACT.email}`} className={LINK_CLASS}>
          {FOUNDATION_CONTACT.email}
        </a>
      </p>
      <p>
        <span className="font-medium">Endereço: </span>
        <span>{FOUNDATION_CONTACT.address}</span>
      </p>
    </section>
  );
}
