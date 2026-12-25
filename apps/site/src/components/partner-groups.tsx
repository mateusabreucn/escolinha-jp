import type { PublicSite } from '@escolinha/api-client';
import { SITE_PARTNER_KINDS } from '@escolinha/shared';
import Image from 'next/image';
import { isSafeExternalUrl, PARTNER_KIND_LABELS } from '@/lib/format';

type Partner = PublicSite['partners'][number];

/** Groups up to this size share a row with the next small group. */
const SMALL_GROUP = 1;

function PartnerLogo({ partner, large }: { partner: Partner; large: boolean }) {
  // The API sends no logo size, so every logo gets a fixed slot: nothing moves when it loads.
  const logo = (
    <Image
      src={partner.logoUrl}
      alt={partner.name}
      width={large ? 200 : 144}
      height={large ? 88 : 64}
      sizes={large ? '200px' : '144px'}
      className={`object-contain object-left ${large ? 'h-19 w-36 sm:h-22 sm:w-50' : 'h-13 w-24 sm:h-16 sm:w-36'}`}
    />
  );
  if (!isSafeExternalUrl(partner.linkUrl)) return logo;
  return (
    <a
      href={partner.linkUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={partner.name}
      className="block rounded-md transition-[transform,opacity] duration-150 ease-out hover:opacity-80 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring motion-reduce:transition-none"
    >
      {logo}
    </a>
  );
}

/** Partner logos by kind, without boxes; kinds with a single logo stand side by side. */
export function PartnerGroups({ partners }: { partners: readonly Partner[] }) {
  const groups = SITE_PARTNER_KINDS.map((kind) => ({
    kind,
    items: partners.filter((partner) => partner.kind === kind),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-9 sm:flex sm:flex-wrap sm:gap-x-14">
      {groups.map(({ kind, items }) => {
        const small = items.length <= SMALL_GROUP && kind !== 'realization';
        return (
          <div key={kind} className={small ? '' : 'col-span-2 sm:w-full'}>
            <h3 className="font-display text-lg leading-tight font-bold text-muted-foreground">
              {PARTNER_KIND_LABELS[kind]}
            </h3>
            <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-5 sm:gap-x-10">
              {items.map((partner) => (
                <li key={partner.id}>
                  <PartnerLogo partner={partner} large={kind === 'realization'} />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
