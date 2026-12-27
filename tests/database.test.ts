import { afterEach, describe, expect, it, vi } from "vitest";

import {
  publishEdition,
  readArticleImageUrl,
  readEdition,
  readLatestEdition,
} from "../src/database";
import { validEditionPublish, validKemarinPublish } from "./fixtures";

interface PreparedCall {
  sql: string;
  args: unknown[];
}

interface FakeDatabaseOptions {
  edition?: Record<string, unknown> | null;
  articles?: Record<string, unknown>[];
}

function fakeDatabase(options: FakeDatabaseOptions = {}) {
  const calls: PreparedCall[] = [];
  let batched: D1PreparedStatement[] = [];
  const database = {
    prepare(sql: string) {
      const call: PreparedCall = { sql, args: [] };
      calls.push(call);
      const statement = {
        bind(...args: unknown[]) {
          call.args = args;
          return statement;
        },
        async first<T>() {
          return (options.edition ?? null) as T | null;
        },
        async all<T>() {
          return {
            success: true,
            results: (options.articles ?? []) as T[],
            meta: {},
          } as D1Result<T>;
        },
      };
      return statement as unknown as D1PreparedStatement;
    },
    async batch(statements: D1PreparedStatement[]) {
      batched = statements;
      return [];
    },
  } as unknown as D1Database;

  return { database, calls, getBatched: () => batched };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("readLatestEdition", () => {
  it("returns null without querying articles when no edition exists", async () => {
    const fake = fakeDatabase({ edition: null });
    await expect(readLatestEdition(fake.database)).resolves.toBeNull();
    expect(fake.calls).toHaveLength(1);
  });

  it("maps D1 rows into the public edition shape and preserves the original curator", async () => {
    const fake = fakeDatabase({
      edition: {
        id: "2026-08-09",
        kind: "hari_ini",
        edition_date: "2026-08-09",
        publication_date: "2026-08-09",
        issue_number: 1,
        masthead_dek: "Ikhtisar dunia pada hari ini.",
        published_at: "2026-08-09T01:00:00.000Z",
        curator_model: "gpt-6.1-sol",
        is_demo: 1,
        masthead_dek_zh: null,
      },
      articles: [
        {
          id: "2026-08-09-1",
          rank: 1,
          section: "humanitarian",
          headline: "Judul laporan kemanusiaan yang telah diperiksa",
          dek: "Keterangan panjang mengenai keadaan kemanusiaan.",
          dateline: "JENEWA",
          source_name: "Penerbit Contoh",
          source_url: "https://example.com/world/report-on-humanitarian-access",
          source_published_at: "2026-08-09T00:00:00Z",
          impact: "Dampak panjang terhadap warga sipil dan layanan pokok.",
          image_url: "https://images.example.com/world/photo.jpg",
        },
        {
          id: "2026-08-09-2",
          rank: 2,
          section: "disaster",
          headline: "Judul laporan bencana yang telah diperiksa",
          dek: "Keterangan panjang mengenai keadaan bencana.",
          dateline: "MANILA",
          source_name: "Penerbit Kedua",
          source_url: "https://example.com/world/report-on-major-disaster",
          source_published_at: "2026-08-09T00:30:00Z",
          impact: "Dampak panjang terhadap tempat tinggal dan layanan pokok.",
          image_url: null,
        },
      ],
    });

    const edition = await readLatestEdition(fake.database);

    expect(fake.calls[1]?.args).toEqual(["2026-08-09"]);
    expect(edition).toMatchObject({
      id: "2026-08-09",
      kind: "hari_ini",
      editionDate: "2026-08-09",
      publicationDate: "2026-08-09",
      issueNumber: 1,
      curatorModel: "gpt-6.1-sol",
      isDemo: true,
    });
    expect(edition?.articles[0]).toMatchObject({
      sourceName: "Penerbit Contoh",
      imageUrl: "https://images.example.com/world/photo.jpg",
    });
    expect(edition?.articles[1]).not.toHaveProperty("imageUrl");
    expect(edition).not.toHaveProperty("translations");
    expect(fake.calls[0]?.sql).toContain("LEFT JOIN edition_translations");
    expect(fake.calls[1]?.sql).toContain("LEFT JOIN article_translations");
  });

  it("returns a Chinese edition only when every translated article is complete", async () => {
    const fake = fakeDatabase({
      edition: {
        id: "2026-08-10",
        kind: "hari_ini",
        edition_date: "2026-08-10",
        publication_date: "2026-08-10",
        issue_number: 2,
        masthead_dek: "Ikhtisar dunia pada hari ini.",
        published_at: "2026-08-10T01:00:00.000Z",
        curator_model: "gpt-6.1-sol",
        is_demo: 0,
        masthead_dek_zh: "今日世界灾情摘要说明各地平民所承受的严重后果。",
      },
      articles: Array.from({ length: 8 }, (_, index) => ({
        id: `2026-08-10-${index + 1}`,
        rank: index + 1,
        section: "humanitarian",
        headline: `Judul laporan kemanusiaan nomor ${index + 1}`,
        dek: "Keterangan panjang mengenai keadaan kemanusiaan.",
        dateline: "JENEWA",
        source_name: "Penerbit Contoh",
        source_url: `https://example.com/world/report-on-humanitarian-access-${index + 1}`,
        source_published_at: "2026-08-10T00:00:00Z",
        impact: "Dampak panjang terhadap warga sipil dan layanan pokok.",
        image_url: null,
        headline_zh: `第${index + 1}号人道危机报告受到关注`,
        dek_zh: "经核实的消息表明当地居民生活及基本公共服务遭受严重扰乱。",
        dateline_zh: "日内瓦",
        impact_zh: "受影响家庭取得粮食、清洁饮水以及医疗照护的渠道已经缩减。",
      })),
    });

    const edition = await readLatestEdition(fake.database);

    expect(edition?.translations?.zhHans.articles).toHaveLength(8);
    expect(edition?.translations?.zhHans.mastheadDek).toBe(
      "今日世界灾情摘要说明各地平民所承受的严重后果。",
    );
    expect(edition?.translations?.zhHans.articles[0]).toMatchObject({
      rank: 1,
      dateline: "日内瓦",
    });
  });

  it("keeps the Chinese edition on a short Kemarin sheet translated to its own length", async () => {
    const fake = fakeDatabase({
      edition: {
        id: "kemarin-2026-08-17",
        kind: "kemarin",
        edition_date: "1991-08-17",
        publication_date: "2026-08-17",
        issue_number: 9,
        masthead_dek: "Arsip hari itu hanya menopang tiga berita.",
        published_at: "2026-08-16T23:06:00.000Z",
        curator_model: "gpt-6.1-sol",
        is_demo: 0,
        masthead_dek_zh: "当日档案仅能支撑三则报道，因此本版篇幅从简。",
      },
      articles: Array.from({ length: 3 }, (_, index) => ({
        id: `kemarin-2026-08-17-${index + 1}`,
        rank: index + 1,
        section: "humanitarian",
        headline: `Judul laporan kemanusiaan nomor ${index + 1}`,
        dek: "Keterangan panjang mengenai keadaan kemanusiaan.",
        dateline: "JENEWA",
        source_name: "Penerbit Contoh",
        source_url: `https://en.wikipedia.org/wiki/Historical_crisis_report_${index + 1}`,
        source_published_at: "1991-08-17T00:00:00Z",
        impact: "Dampak panjang terhadap warga sipil dan layanan pokok.",
        image_url: null,
        headline_zh: `第${index + 1}号人道危机报告受到关注`,
        dek_zh: "经核实的消息表明当地居民生活及基本公共服务遭受严重扰乱。",
        dateline_zh: "日内瓦",
        impact_zh: "受影响家庭取得粮食、清洁饮水以及医疗照护的渠道已经缩减。",
      })),
    });

    const edition = await readEdition(fake.database, "2026-08-17", "kemarin");

    // Three of three translated is complete, and the reader keeps its language switch.
    expect(edition?.articles).toHaveLength(3);
    expect(edition?.translations?.zhHans.articles).toHaveLength(3);
  });

  it("drops the Chinese edition when a short sheet is only partly translated", async () => {
    const fake = fakeDatabase({
      edition: {
        id: "kemarin-2026-08-17",
        kind: "kemarin",
        edition_date: "1991-08-17",
        publication_date: "2026-08-17",
        issue_number: 9,
        masthead_dek: "Arsip hari itu hanya menopang tiga berita.",
        published_at: "2026-08-16T23:06:00.000Z",
        curator_model: "gpt-6.1-sol",
        is_demo: 0,
        masthead_dek_zh: "当日档案仅能支撑三则报道，因此本版篇幅从简。",
      },
      articles: Array.from({ length: 3 }, (_, index) => ({
        id: `kemarin-2026-08-17-${index + 1}`,
        rank: index + 1,
        section: "humanitarian",
        headline: `Judul laporan kemanusiaan nomor ${index + 1}`,
        dek: "Keterangan panjang mengenai keadaan kemanusiaan.",
        dateline: "JENEWA",
        source_name: "Penerbit Contoh",
        source_url: `https://en.wikipedia.org/wiki/Historical_crisis_report_${index + 1}`,
        source_published_at: "1991-08-17T00:00:00Z",
        impact: "Dampak panjang terhadap warga sipil dan layanan pokok.",
        image_url: null,
        // The last story never got a translation, so switching would lose it.
        ...(index === 2
          ? {}
          : {
              headline_zh: `第${index + 1}号人道危机报告受到关注`,
              dek_zh: "经核实的消息表明当地居民生活及基本公共服务遭受严重扰乱。",
              dateline_zh: "日内瓦",
              impact_zh: "受影响家庭取得粮食、清洁饮水以及医疗照护的渠道已经缩减。",
            }),
      })),
    });

    const edition = await readEdition(fake.database, "2026-08-17", "kemarin");

    expect(edition?.articles).toHaveLength(3);
    expect(edition).not.toHaveProperty("translations");
  });

  it("selects an archived edition by its exact publication date", async () => {
    const fake = fakeDatabase({ edition: null });

    await expect(readEdition(fake.database, "2026-08-09")).resolves.toBeNull();

    expect(fake.calls[0]?.sql).toContain("WHERE e.kind = ?");
    expect(fake.calls[0]?.sql).toContain("AND e.publication_date = ?");
    expect(fake.calls[0]?.args).toEqual(["hari_ini", "2026-08-09"]);
  });

  it("selects a Kemarin sheet by publication date and kind", async () => {
    const fake = fakeDatabase({ edition: null });
    await expect(readEdition(fake.database, "2026-08-09", "kemarin")).resolves.toBeNull();
    expect(fake.calls[0]?.args).toEqual(["kemarin", "2026-08-09"]);
  });
});

describe("publishEdition", () => {
  it("upserts one edition, clears its former articles, and inserts eight stories in rank order", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-09T02:03:04.000Z"));
    const fake = fakeDatabase();
    const edition = validEditionPublish();
    edition.articles.reverse();

    await expect(publishEdition(fake.database, edition)).resolves.toEqual({
      editionId: "2026-08-09",
      articleCount: 8,
    });

    expect(fake.getBatched()).toHaveLength(19);
    expect(fake.calls[0]?.sql).toContain("ON CONFLICT(id) DO UPDATE");
    expect(fake.calls[0]?.args).toEqual([
      "2026-08-09",
      "hari_ini",
      "2026-08-09",
      "2026-08-09",
      1,
      edition.mastheadDek,
      "2026-08-09T02:03:04.000Z",
      "gpt-6.2-sol",
    ]);
    expect(fake.calls[1]).toMatchObject({
      sql: "DELETE FROM articles WHERE edition_id = ?",
      args: ["2026-08-09"],
    });
    expect(fake.calls[2]?.sql).toContain("INSERT INTO edition_translations");
    expect(fake.calls[2]?.args).toEqual([
      "2026-08-09",
      edition.translations.zhHans.mastheadDek,
    ]);
    const articleCalls = fake.calls.filter((call) => call.sql.includes("INSERT INTO articles"));
    const translationCalls = fake.calls.filter((call) =>
      call.sql.includes("INSERT INTO article_translations"),
    );
    expect(articleCalls.map((call) => call.args[0])).toEqual(
      Array.from({ length: 8 }, (_, index) => `2026-08-09-${index + 1}`),
    );
    expect(translationCalls).toHaveLength(8);
    expect(fake.calls[0]?.sql).toContain("INSERT INTO editions");
    expect(articleCalls[0]?.args.at(-1)).toBe("https://images.example.com/world/crisis-photo.jpg");
    expect(articleCalls[1]?.args.at(-1)).toBeNull();
    expect(translationCalls[0]?.args.slice(1)).toEqual([
      edition.translations.zhHans.articles[0]?.headline,
      edition.translations.zhHans.articles[0]?.dek,
      edition.translations.zhHans.articles[0]?.dateline,
      edition.translations.zhHans.articles[0]?.impact,
    ]);
  });

  it("stores a Kemarin sheet under a kind-prefixed id and the Perth publication date", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-09T02:03:04.000Z"));
    const fake = fakeDatabase();
    const edition = validKemarinPublish();

    await expect(publishEdition(fake.database, edition)).resolves.toEqual({
      editionId: "kemarin-2026-08-09",
      articleCount: 8,
    });
    expect(fake.calls[0]?.args.slice(0, 5)).toEqual([
      "kemarin-2026-08-09",
      "kemarin",
      "1991-08-09",
      "2026-08-09",
      1,
    ]);
  });
});

describe("readArticleImageUrl", () => {
  it("looks up only the stored image for an edition and rank", async () => {
    const fake = fakeDatabase({
      edition: { image_url: "https://images.example.com/world/crisis-photo.jpg" },
    });

    await expect(readArticleImageUrl(fake.database, "2026-08-11", 1)).resolves.toBe(
      "https://images.example.com/world/crisis-photo.jpg",
    );
    expect(fake.calls[0]?.args).toEqual(["hari_ini", "2026-08-11", 1]);
    expect(fake.calls[0]?.sql).toContain("WHERE e.kind = ? AND e.publication_date = ? AND a.rank = ?");
  });
});
