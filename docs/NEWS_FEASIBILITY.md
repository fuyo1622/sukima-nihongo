# Level-graded news: feasibility

Survey of 2026-11-19 for a news section like Todaii Easy Japanese: current news, rewritten for each level.

**Verdict: feasible.** About 2–3 sessions of Claude work. One decision is the owner's: who writes the articles
every day (see [Cost and effort](#cost-and-effort)). Nothing has been built yet.

## What the target app does

Todaii grades articles "from major Japanese media" from N5 to N1 and adds a translation, grammar notes,
tap-a-word dictionary entries, human-voiced audio and a spaced-repetition word notebook (paid plans for more).

## Where the news text can come from

The web app and the APK are public, so the text has to be ours or openly licensed.

| Source | Usable? | Why |
|---|---|---|
| NHK NEWS WEB EASY / NHK news | No | NHK news moved into NHK ONE in October 2025 and is free only with a Japanese license-fee contract, except in emergencies, so learners in Taiwan can't open it. NEWS WEB EASY's own status is unverified (NHK's site can't be fetched from here; a 2025 workshop deck reportedly says it ran until September 2024). Its text can't be republished either way. |
| Commercial news (Jiji, Kyodo, Yomiuri…) | Link only | Copyrighted; we can link to an article, not copy it. |
| Japanese Wikipedia, `Portal:最近の出来事` | **Yes**: fact source | CC BY-SA 4.0, so it can be adapted with a credit line. |
| Government announcements | Yes: optional second source | 政府標準利用規約 2.0 / 公共データ利用規約 1.0 are CC BY 4.0-compatible and allow adaptation. |

Tested on 2026-11-19: the entries live on a monthly page, `Portal:最近の出来事/2026年11月`, which the MediaWiki
API returns as wikitext (it had been edited the same day). Each day has 1–3 entries; each entry is one sentence
of about 100–150 characters with topic tags such as （政治）（スポーツ）（科学）（事件）（訃報） and a link to
Jiji or Kyodo, for example
`（科学）（IT）理化学研究所のスーパーコンピュータ「富岳」の運用システムに不正アクセス。…`. One sentence is enough
for beginner and intermediate versions; advanced versions need background from the Wikipedia articles the entry
links to (same license).

## Proposed design

**Pipeline** (GitHub Actions, once a day around 06:00 JST):

1. Read the month page; skip unsuitable tags such as （事件） (crime); pick up to 2 new entries.
2. Fetch the lead sections of the linked articles as background.
3. One request per entry with a structured-output schema: a title and body at 初級 (N5–N4), 中級 (N3) and
   高級 (N2–N1), split into words with reading and dictionary form; a 繁中 (Taiwan) translation per sentence;
   a word list with glosses and JLPT levels. The prompt allows only facts from the input.
4. Checks before publishing, reusing the content tooling: schema, furigana alignment, the share of words above
   the target level (against the course word lists), length per level. Failures are retried or dropped.
5. Write `public/news/<date>.json` and `public/news/index.json` and commit them; Vercel serves them with the web
   app. The APK workflow gets `public/news/**` added to its ignored paths.

Every article carries 「根據維基百科（CC BY-SA 4.0）改寫・AI 撰寫」 and its source links, and its text is
CC BY-SA 4.0 (share-alike applies to the news texts only).

**App:**

- A 「新聞」 tab (list by date and topic, with a level badge) and a 今天 card with today's article at the
  learner's level.
- Reader: level switch; furigana on/off (existing `Ruby`); tap a word for reading, meaning and level; sentence
  translations; read aloud (existing `speech.ts`); the original Wikipedia sentence as 原文; source and credit.
- Review: words that are in the course go straight into 複習. Most news words are not: a spot check found 10
  of 36 key words from this month's entries in the course (会議 and 空港 N4, 調査 N3, 通信 N2 are; 憲法,
  判決, 首脳 and 選挙権 are not). Reviewing the rest needs a new "news word" item type, with distractors from
  same-level course words.
- Offline: the last ~14 days of articles are kept on the phone and refreshed when online.

## Cost and effort

| Who writes the articles | Running cost | Notes |
|---|---|---|
| Claude API from GitHub Actions | Opus 5.5 ≈ US$7–10/month, Sonnet 5.5 ≈ US$4–5, Haiku 5.5 ≈ US$0.2–0.5 | Fully automatic. Estimates assume 2 articles a day, 3 levels each with translations and word lists (~4k input and 5–7k output tokens per article); the Batch API would roughly halve them. Needs an Anthropic API account with billing, and the key stored as a GitHub secret by the owner. |
| Claude Code routine (scheduled cloud agent) | Part of the Claude subscription | No API bill; uses the plan's usage limits every day. |
| Only in our sessions | None | Batches of articles written while we work; not daily. |

Five levels (N5–N1 separately, like Todaii) instead of three would cost about 60% more output.

Claude's work: the pipeline with tests against a mocked API (~1 session); the tab, reader, cache and review
integration (~1–2 sessions). The owner's: choose the writer; for the API, create the account and store the key
with one script (~10 min).

## Risks

- **Mistakes in facts or Japanese** written by the model: facts-only prompt, automatic checks, 原文 and source
  links next to each article, an 「AI 撰寫」 label and a report button. The native-speaker review (J5) applies.
- **Thin input for advanced levels:** background from the linked Wikipedia articles.
- **Days without a suitable entry:** earlier news stays readable; government announcements can fill gaps.
- **Topic mix:** crime and obituaries are common on the portal and are filtered by tag.

## Sources

- [Todaii Easy Japanese on the App Store](https://apps.apple.com/tw/app/todaii-easy-japanese-%E6%97%A5%E6%96%87%E5%AD%B8%E7%BF%92/id1107177166)
- [ITmedia: NHK news site "paid except in emergencies"](https://www.itmedia.co.jp/mobile/spv/2510/08/news116.html) and
  [NHK ONE launch](https://www.itmedia.co.jp/pcuser/articles/2507/29/news108.html)
- [JLR2025 workshop deck that links NEWS WEB EASY and an NHK notice](https://jedworkshop.github.io/JLR2025/materials/e-2.pdf)
- [Japanese Wikipedia: Portal:最近の出来事](https://ja.wikipedia.org/wiki/Portal:最近の出来事)
- [Digital Agency: 公共データ利用規約 / 政府標準利用規約 2.0 outline](https://digital.go.jp/assets/contents/node/basic_page/field_ref_resources/f7fde41d-ffca-4b2a-9b25-94b8a701a037/b44a7e0c/20240705_resources_data_outline_07.pdf)
