import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PostDetailView } from '@/components/post-detail-view';
import { SiteFallback } from '@/components/site-fallback';
import { SiteShell } from '@/components/site-shell';
import { fetchPublicPost, fetchPublicSite } from '@/lib/api';
import {
  absoluteUrl,
  buildArticleJsonLd,
  getSiteUrl,
  postExcerpt,
  serializeJsonLd,
} from '@/lib/seo';

export const dynamic = 'force-dynamic';

export interface PostPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PostPageProps): Promise<Metadata> {
  const { id } = await params;
  const result = await fetchPublicPost(id);
  if (result.status !== 'ok') {
    return {
      title: 'Publicação não encontrada',
      robots: { index: false, follow: false },
    };
  }

  const { post } = result;
  const siteUrl = getSiteUrl();
  const canonical = absoluteUrl(`/novidades/${post.id}`, siteUrl);
  const description = postExcerpt(post, 160);
  const firstImage = post.images[0];
  const imageUrl = firstImage ? absoluteUrl(firstImage.url, siteUrl) : undefined;

  return {
    title: post.title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'article',
      locale: 'pt_BR',
      url: canonical,
      siteName: 'Escolinha JP',
      title: post.title,
      description,
      publishedTime: post.day,
      ...(imageUrl ? { images: [{ url: imageUrl, alt: firstImage?.caption ?? post.title }] } : {}),
    },
    twitter: {
      card: imageUrl ? 'summary_large_image' : 'summary',
      title: post.title,
      description,
      ...(imageUrl ? { images: [imageUrl] } : {}),
    },
  };
}

export default async function PostPage({ params }: PostPageProps) {
  const { id } = await params;
  const [postResult, site] = await Promise.all([fetchPublicPost(id), fetchPublicSite()]);

  if (postResult.status === 'not_found') {
    notFound();
  }
  if (postResult.status === 'error') {
    return <SiteFallback />;
  }

  const foundationName = site?.foundation.name ?? 'Escolinha JP';
  const jsonLd = buildArticleJsonLd(postResult.post, foundationName);

  return (
    <SiteShell site={site}>
      <script
        type="application/ld+json"
        // Safe: serializeJsonLd escapes `<` as `\u003c` on server-controlled schema.org JSON.
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <PostDetailView post={postResult.post} />
    </SiteShell>
  );
}
