"use cache";

import { absoluteUrl } from "@rallly/utils/absolute-url";
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MDXRemote } from "next-mdx-remote/rsc";
import { Trans } from "react-i18next/TransWithoutContext";
import DateFormatter from "@/components/blog/date-formatter";
import { PostCodeBlock } from "@/components/blog/post-code-block";
import { PostFaq } from "@/components/blog/post-faq";
import { Cta } from "@/components/home/cta";
import { FaqItem } from "@/components/home/faq";
import { JsonLd } from "@/components/json-ld";
import { Section } from "@/components/section";
import { LinkBase } from "@/i18n/client/link";
import { getTranslation } from "@/i18n/server";
import { getPostAlternates } from "@/lib/alternates";
import { getAllPosts, getPostBySlug, getPostLocales } from "@/lib/api";
import { getCategoryLabels } from "@/lib/blog-categories";
import { localizePostHref } from "@/lib/post-links";

export default async function Page(props: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  cacheLife("max");
  const params = await props.params;
  const { t, i18n } = await getTranslation(params.locale, [
    "blog",
    "common",
    "home",
  ]);
  const post = getPostBySlug(
    params.slug,
    [
      "title",
      "date",
      "slug",
      "author",
      "category",
      "excerpt",
      "content",
      "updated",
      "contentLocale",
    ],
    params.locale,
  );

  if (!post) {
    notFound();
  }

  const categoryLabels = getCategoryLabels(t);
  const alternates = getPostAlternates({
    locale: params.locale,
    slug: post.slug,
    translatedLocales: getPostLocales(post.slug),
  });
  const url = String(alternates?.canonical);
  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.excerpt,
    image: ogImageUrl(post),
    datePublished: post.date,
    dateModified: post.updated ?? post.date,
    inLanguage: post.contentLocale,
    url,
    mainEntityOfPage: url,
    author: {
      "@type": "Person",
      name: "Luke Vella",
      url: "https://twitter.com/imlukevella",
    },
    publisher: {
      "@type": "Organization",
      name: "Rallly",
      url: absoluteUrl(),
      logo: {
        "@type": "ImageObject",
        url: absoluteUrl("/android-chrome-512x512.png"),
      },
    },
  };

  return (
    <div className="divide-y">
      <JsonLd data={articleSchema} />
      <Section>
        <nav className="flex items-center gap-2 text-sm">
          <LinkBase href="/blog" className="text-gray-500 hover:text-gray-800">
            <Trans
              t={t}
              i18n={i18n}
              ns="common"
              i18nKey="blog"
              defaults="Blog"
            />
          </LinkBase>
          {post.category ? (
            <>
              <span aria-hidden="true" className="text-gray-400">
                /
              </span>
              <span className="text-gray-800">
                {categoryLabels[post.category] ?? post.category}
              </span>
            </>
          ) : null}
        </nav>
        <h1 className="mt-8 max-w-2xl text-balance font-medium text-3xl text-gray-800 tracking-tight sm:text-4xl">
          {post.title}
        </h1>
        <div className="mt-8 flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between lg:gap-16">
          <aside className="lg:sticky lg:top-[calc(var(--site-header-height,61px)+2rem)] lg:order-2 lg:w-56 lg:shrink-0">
            <dl className="flex flex-wrap gap-x-12 gap-y-6 lg:flex-col">
              <div>
                <dt className="text-gray-500 text-sm">
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="blog"
                    i18nKey="blogPublishedOn"
                    defaults="Published on"
                  />
                </dt>
                <dd className="mt-1 text-gray-800">
                  <DateFormatter dateString={post.date} />
                </dd>
              </div>
              <div>
                <dt className="text-gray-500 text-sm">
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="blog"
                    i18nKey="blogWrittenBy"
                    defaults="Written by"
                  />
                </dt>
                <dd className="mt-1 flex items-center gap-2">
                  <Image
                    src="https://d39ixtfgglw55o.cloudfront.net/images/luke.webp"
                    width={24}
                    height={24}
                    className="rounded-full"
                    alt=""
                  />
                  <Link
                    className="text-gray-800 hover:underline"
                    href="https://twitter.com/imlukevella"
                  >
                    Luke Vella
                  </Link>
                </dd>
              </div>
            </dl>
          </aside>
          <article
            lang={post.contentLocale}
            className="longform min-w-0 max-w-2xl lg:order-1"
          >
            <MDXRemote
              source={post.content}
              components={{
                PostFaq,
                FaqItem,
                pre: PostCodeBlock,
                a: ({ href, ...rest }: React.ComponentProps<"a">) => (
                  <a
                    {...rest}
                    href={localizePostHref({
                      href,
                      locale: post.contentLocale,
                      isPostTranslated: (slug) =>
                        getPostLocales(slug).includes(post.contentLocale),
                    })}
                  />
                ),
              }}
            />
          </article>
        </div>
      </Section>
      <Section className="sm:py-24">
        <Cta
          locale={params.locale}
          title={
            <Trans
              t={t}
              i18n={i18n}
              ns="home"
              i18nKey="finalCtaTitle"
              defaults="Ready to find the best time to meet?"
            />
          }
          description={
            <Trans
              t={t}
              i18n={i18n}
              ns="home"
              i18nKey="finalCtaDescription"
              defaults="Set up your poll in under a minute. No account, no chasing people for replies."
            />
          }
          buttonLabel={
            <Trans
              t={t}
              i18n={i18n}
              ns="home"
              i18nKey="createAPoll"
              defaults="Create a poll"
            />
          }
          hint={
            <Trans
              t={t}
              i18n={i18n}
              ns="home"
              i18nKey="hint"
              defaults="It's free! No login required."
            />
          }
        />
      </Section>
    </div>
  );
}

function ogImageUrl(post: { title?: string; excerpt?: string }) {
  return absoluteUrl("/api/og-image", {
    title: post.title,
    excerpt: post.excerpt,
  });
}

export async function generateStaticParams() {
  const posts = getAllPosts(["slug"]);
  return posts.map((post) => ({
    slug: post.slug,
  }));
}

const META_DESCRIPTION_MAX_LENGTH = 160;

// Search results cut descriptions at about 160 characters, so a longer
// excerpt is shortened at a word boundary instead of mid word.
function toMetaDescription(excerpt: string | undefined) {
  if (!excerpt || excerpt.length <= META_DESCRIPTION_MAX_LENGTH) {
    return excerpt;
  }
  // Back off one unit rather than keep half of a surrogate pair (an emoji).
  const end = /[\uD800-\uDBFF]/.test(excerpt[META_DESCRIPTION_MAX_LENGTH - 2])
    ? META_DESCRIPTION_MAX_LENGTH - 2
    : META_DESCRIPTION_MAX_LENGTH - 1;
  const cut = excerpt.slice(0, end);
  const lastSpace = cut.lastIndexOf(" ");
  const shortened = lastSpace > 100 ? cut.slice(0, lastSpace) : cut;
  return `${shortened.replace(/[\s,.;:!?、。，]+$/u, "")}…`;
}

export async function generateMetadata(props: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  cacheLife("max");
  const params = await props.params;
  const post = getPostBySlug(
    params.slug,
    ["title", "date", "slug", "author", "excerpt"],
    params.locale,
  );

  if (!post) {
    notFound();
  }

  const alternates = getPostAlternates({
    locale: params.locale,
    slug: post.slug,
    translatedLocales: getPostLocales(post.slug),
  });

  const description = toMetaDescription(post.excerpt);

  return {
    title: post.title,
    description,
    alternates,
    openGraph: {
      type: "article",
      publishedTime: post.date,
      title: post.title,
      description,
      url: String(alternates?.canonical),
      images: [
        {
          url: ogImageUrl(post),
          width: 1200,
          height: 630,
          alt: post.title,
          type: "image/png",
        },
      ],
    },
  };
}
