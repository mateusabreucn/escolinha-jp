import { sql, type SQL } from 'drizzle-orm';

/** Qualified, because inside the sub-selects a bare `id` would be the other table's own column. */
export const FILE_ID = sql`"files"."id"`;

/**
 * The conditions that say no row points to this `files` row: the foreign keys that can hold a
 * public site image. A purge or a delete that adds them can never leave a broken link, whatever a
 * client sent as an image id.
 */
export function siteImageUnreferenced(): SQL[] {
  return [
    sql`not exists (select 1 from site_settings s where s.hero_image_file_id = ${FILE_ID} or s.about_image_file_id = ${FILE_ID})`,
    sql`not exists (select 1 from site_races r where r.image_file_id = ${FILE_ID})`,
    sql`not exists (select 1 from site_partners p where p.logo_file_id = ${FILE_ID})`,
    sql`not exists (select 1 from post_images i where i.public_file_id = ${FILE_ID})`,
  ];
}
