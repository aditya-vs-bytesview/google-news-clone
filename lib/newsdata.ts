// Server-only NewsData.io client. Never import this into a 'use client' file.
// Docs: https://newsdata.io/documentation (API v2)

const BASE_URL = 'https://newsdata.io/api/2';

export type SentimentLabel = 'positive' | 'neutral' | 'negative';

// ai.sentiment is usually { label, score }, but some plans return a plain string or null.
export type ArticleSentiment =
  | {
      label: SentimentLabel | null;
      score: { positive: number; neutral: number; negative: number } | null;
    }
  | string
  | null;

// AI enrichment is plan-specific: every field may be null or missing on a free key.
// tag / region / organization can be an array, a comma-separated string, or null.
export type ArticleAI = {
  summary?: string | null;
  sentiment?: ArticleSentiment;
  tag?: string[] | string | null;
  region?: string[] | string | null;
  organization?: string[] | string | null;
};

export type ArticleSource = {
  name: string | null;
  url: string | null;
  icon_url: string | null;
  priority: number | null;
};

export type ArticleMedia = {
  image_url: string | null;
  video_url: string | null;
};

// A NewsData.io v2 article: the flat v1 fields now live in nested source{} / media{} / ai{}.
export type Article = {
  id: string;
  title: string | null;
  meta_description: string | null;
  content?: string | null; // paid (full-content plans); null otherwise
  url: string | null;
  published_at: string | null; // RFC 3339, e.g. 2026-10-22T06:15:00Z
  fetched_at?: string | null;
  datatype?: string;
  language?: string | null;
  country?: string[] | null;
  category?: string[] | null;
  keyword?: string[] | null;
  creator?: string[] | null;
  duplicate?: boolean;
  media?: ArticleMedia | null;
  source?: ArticleSource | null;
  ai?: ArticleAI | null;
};

export type FetchParams = {
  q?: string;
  category?: string;
  country?: string;
  language?: string;
  page?: string;
};

export type NewsResult = {
  articles: Article[];
  next_page: string | null;
  total_results: number;
  error?: string;
};

export function getApiKey(): string | null {
  const key = process.env.NEWSDATA_API_KEY;
  return key && key.trim() ? key.trim() : null;
}

function explainError(status: number): string {
  switch (status) {
    case 401:
      return 'Invalid API key (401). Check NEWSDATA_API_KEY in your .env.local file.';
    case 403:
      return 'This request requires a paid NewsData.io plan (403). It was skipped — the free feed still works.';
    case 422:
      return 'NewsData.io could not process this query (422). It may rely on a paid-only parameter.';
    case 429:
      return 'Rate limit reached (429). The free tier is limited — wait a moment and try again.';
    default:
      return `NewsData.io request failed (HTTP ${status}).`;
  }
}

export async function fetchNews(params: FetchParams = {}): Promise<NewsResult> {
  const apiKey = getApiKey();
  if (!apiKey) {
    return {
      articles: [],
      next_page: null,
      total_results: 0,
      error:
        'NEWSDATA_API_KEY is not set. Copy .env.example to .env.local and add a free key from https://newsdata.io.',
    };
  }

  const url = new URL(`${BASE_URL}/news`);
  url.searchParams.set('apikey', apiKey);
  url.searchParams.set('language', params.language ?? 'en');
  if (params.q) url.searchParams.set('q', params.q);
  if (params.category) url.searchParams.set('category', params.category);
  if (params.country) url.searchParams.set('country', params.country);
  if (params.page) url.searchParams.set('page', params.page);

  try {
    const res = await fetch(url.toString(), { next: { revalidate: 60 } });

    if (!res.ok) {
      return { articles: [], next_page: null, total_results: 0, error: explainError(res.status) };
    }

    const data = await res.json();

    if (data?.status !== 'success') {
      // v2 error shape: { status: "error", results: { message, code } }
      const message =
        data?.results?.message || data?.message || 'NewsData.io returned an error response.';
      return { articles: [], next_page: null, total_results: 0, error: String(message) };
    }

    const articles: Article[] = Array.isArray(data.results)
      ? data.results.filter((a: unknown): a is Article => !!a && typeof a === 'object')
      : [];

    return {
      articles,
      next_page: typeof data.next_page === 'string' && data.next_page ? data.next_page : null,
      total_results: typeof data.total_results === 'number' ? data.total_results : 0,
    };
  } catch {
    return {
      articles: [],
      next_page: null,
      total_results: 0,
      error: 'Network error reaching NewsData.io. Check your connection and try again.',
    };
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// published_at is RFC 3339 (e.g. 2026-10-22T06:15:00Z) or null.
// Deterministic (UTC) formatting to avoid server/client hydration drift.
export function formatDate(input: string | null | undefined): string {
  if (!input) return '';
  const d = new Date(input);
  if (isNaN(d.getTime())) return input;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()} · ${hh}:${mm} UTC`;
}
