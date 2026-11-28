import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import { Agent, fetch, type Response } from 'undici';
import { assertPublicUrl, safeLookup } from './ssrf';

export type LinkPreview = {
  title: string | null;
  imageUrl: string | null;
};

const TIMEOUT_MS = 5000;
const MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 5;
const EMPTY: LinkPreview = { title: null, imageUrl: null };

@Injectable()
export class LinkPreviewService {
  private readonly logger = new Logger(LinkPreviewService.name);
  private readonly agent = new Agent({ connect: { lookup: safeLookup } });

  async fetchPreview(url: string): Promise<LinkPreview> {
    try {

      const res = await this.safeFetch(url, AbortSignal.timeout(TIMEOUT_MS));

      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok || !contentType.includes('text/html')) {
        await res.body?.cancel();
        return EMPTY;
      }

      const html = await this.readLimited(res, MAX_BYTES);
      return this.parse(html, res.url);
    } catch (err) {
      const reason =
        err instanceof Error && err.cause
          ? `${err.message} (cause: ${String(err.cause)})`
          : String(err);
      this.logger.warn(`Preview failed for ${url}: ${reason}`);
      return EMPTY;
    }
  }

  private async safeFetch(url: string, signal: AbortSignal): Promise<Response> {
    let current = url;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      assertPublicUrl(current);

      const res = await fetch(current, {
        dispatcher: this.agent,
        redirect: 'manual',
        signal,
        headers: {
          'User-Agent': 'snipfield-preview/1.0',
          Accept: 'text/html',
        },
      });

      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel();
        current = new URL(location, current).href;
        continue;
      }

      return res;
    }

    throw new Error('Too many redirects');
  }

  private parse(html: string, pageUrl: string): LinkPreview {
    const $ = cheerio.load(html);

    const title =
      $('meta[property="og:title"]').attr('content')?.trim() ||
      $('title').first().text().trim() ||
      null;

    const rawImage = $('meta[property="og:image"]').attr('content')?.trim();

    return {
      title: title ? title.slice(0, 200) : null,
      imageUrl: this.toHttpUrl(rawImage, pageUrl),
    };
  }

  private toHttpUrl(value: string | undefined, base: string): string | null {
    if (!value) {
      return null;
    }
    try {
      const parsed = new URL(value, base);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
        ? parsed.href
        : null;
    } catch {
      return null;
    }
  }

  private async readLimited(res: Response, maxBytes: number): Promise<string> {
    if (!res.body) {
      return '';
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      chunks.push(value);
      total += value.length;
    }
    await reader.cancel();

    return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, maxBytes));
  }
}