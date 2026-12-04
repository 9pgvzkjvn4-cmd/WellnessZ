# MediWish sandbox: content schema (v1)

All demo content lives in `content/` as JSON and is loaded into the database by `npm run seed`
(also run automatically on first start). The loader validates every file. A file that breaks a
rule below stops the seed with a clear message.

## Non-negotiable rules (from the build plan, section 6)

1. Every claim has at least one source that is not tier `X` (excluded).
2. A traditional remedy is never presented as a proven cure. Never write "cures", "guaranteed",
   "miracle", "proven to treat", "eliminates", "reverses" in learner-facing text.
3. No personal dosing in learner-facing text: no "take 500 mg", "2 capsules twice a day",
   "3 g per day", "drink 3 cups". Standard pharmacopoeia preparations are described
   qualitatively ("dried rhizome powder", "decoction"). Numbers about *studies* are fine
   ("trials lasting 8 to 12 weeks", "12 trials with 1,000 people").
4. No diagnosis and no treatment plans. Write as education about what traditions say and what
   research shows.
5. Topics about serious conditions set `"serious_condition": true` (the app adds the
   "do not stop prescribed treatment" notice automatically; do not write it yourself).
6. Never copy text from a source. Write our own summary, cite it and deep-link it.
7. Never invent a citation, PMID, DOI or URL. If you cannot verify it, do not use it.

## Identifiers

* Tradition slugs (exactly these 12): `modern`, `ayurveda`, `tcm`, `unani`, `siddha`,
  `sowa_rigpa`, `kampo`, `homeopathy`, `western_herbal`, `naturopathy`, `yoga`, `indigenous`.
* Topic slugs: lowercase kebab-case, e.g. `turmeric`, `knee-osteoarthritis-pain`,
  `qi-and-yin-yang`, `tradition-ayurveda`.
* Source ids: `pmid-<PMID>`, `nccih-<page-slug>`, `who-<short>`, `ods-<short>`, `fda-<short>`,
  `classical-<short>`, `nhmrc-<short>`, `medlineplus-<short>`, `ayush-<short>`, `other-<short>`.
  The same source id may appear in several source files only if every field is identical.
* Claim ids: `<topic-slug>-c<n>`, e.g. `turmeric-c3`.

## Source files: `content/sources/<name>.json`

An array of source objects:

```json
{
  "id": "pmid-27136449",
  "tier": "A",
  "type": "guideline",
  "citation": "Qaseem A, et al. Management of chronic insomnia disorder in adults: a clinical practice guideline from the American College of Physicians. Ann Intern Med. 2016;165(2):125-133.",
  "url": "https://pubmed.ncbi.nlm.nih.gov/27136449/",
  "pmid": "27136449",
  "doi": "10.7326/M15-2175",
  "edition": null,
  "licence": "Abstract copyright of publisher",
  "reuse_allowed": "link_and_summary",
  "commercial_ok": false,
  "verified_title": "Management of Chronic Insomnia Disorder in Adults: A Clinical Practice Guideline From the American College of Physicians."
}
```

* `tier`: `A` authoritative (WHO, Cochrane and other systematic reviews, clinical guidelines,
  official pharmacopoeias, regulator labels and safety notices), `B` primary and canonical
  (classical texts, individual peer-reviewed trials), `C` expert (government/research-council
  fact sheets such as NCCIH or NIH ODS, university textbooks), `D` living tradition (oral
  knowledge with consent; do not use in v1), `X` excluded (marketing; never used).
* `type`: `systematic_review`, `guideline`, `rct`, `observational`, `lab`,
  `pharmacopoeia`, `classical_text`, `textbook`, `fact_sheet`, `regulator_notice`, `oral`.
* `reuse_allowed`: `none`, `link_and_summary`, `quote_short`, `full`. PubMed abstracts and
  Cochrane: `link_and_summary`. US government pages (NCCIH, ODS, FDA, MedlinePlus):
  `link_and_summary` (we still write our own words). Public-domain classical originals:
  `quote_short`.
* `verified_title`: required for every `pmid-*` source. Copy the title returned by
  `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=<PMID>`.
  For web pages, the page title you saw when you fetched it.

## Topic files: `content/topics/<slug>.json`

```json
{
  "slug": "turmeric",
  "kind": "herb",
  "canonical_name": "Turmeric",
  "scientific_name": "Curcuma longa L.",
  "traditions": ["ayurveda", "tcm", "western_herbal", "modern"],
  "flagship": false,
  "serious_condition": false,
  "status": "draft",
  "icon": "leaf",
  "names": [
    { "name": "Turmeric", "lang": "en", "script": "Latn", "type": "common" },
    { "name": "हल्दी", "lang": "hi", "script": "Deva", "type": "common" },
    { "name": "हरिद्रा", "lang": "sa", "script": "Deva", "tradition": "ayurveda", "type": "classical" },
    { "name": "haridra", "lang": "sa", "script": "Latn", "tradition": "ayurveda", "type": "transliteration" },
    { "name": "姜黄", "lang": "zh", "script": "Hans", "tradition": "tcm", "type": "classical" },
    { "name": "jiāng huáng", "lang": "zh", "script": "Latn", "tradition": "tcm", "type": "pinyin" },
    { "name": "Curcuma longa", "lang": "la", "script": "Latn", "type": "scientific" }
  ],
  "i18n": {
    "en": {
      "title": "Turmeric",
      "tagline": "A golden rhizome used in Ayurveda, Chinese medicine and kitchens worldwide.",
      "summary_short": "2 to 3 sentences for a curious reader.",
      "summary_full": "1 to 2 short paragraphs for students and practitioners."
    },
    "hi": {
      "title": "हल्दी",
      "tagline": "…",
      "summary_short": "…",
      "summary_full": "…"
    }
  },
  "sections": [
    {
      "kind": "classical_source",
      "tradition": "ayurveda",
      "original_script_text": "हरिद्रा कटुका तिक्ता …",
      "transliteration": "haridrā kaṭukā tiktā …",
      "translation": { "en": "Our own short translation.", "hi": "…" },
      "source": "classical-bhavaprakasha",
      "locator": "Haritakyadi varga (verse numbering varies by edition)"
    },
    {
      "kind": "monograph",
      "items": [
        { "text": { "en": "Our own one-line description of the official monograph (name, part used, preparation, qualitative)." }, "source": "who-monographs-vol1", "locator": "Rhizoma Curcumae Longae" }
      ]
    },
    {
      "kind": "practice_notes",
      "body": { "en": "How the tradition uses or thinks about it, in our own words. No doses." }
    }
  ],
  "claims": [
    {
      "id": "turmeric-c1",
      "claim_type": "safety",
      "tradition": "modern",
      "condition": "warfarin",
      "approach": null,
      "statement": { "en": "One plain sentence.", "hi": "…" },
      "badge": "safety_alert",
      "rationale": "Why this badge, in one or two sentences, naming the source types.",
      "sources": [ { "id": "nccih-turmeric", "locator": "Safety", "supports": "supports" } ]
    }
  ],
  "edges": [
    { "to": "warfarin", "relation": "interacts_with", "claim": "turmeric-c1" }
  ],
  "related": ["ginger", "knee-osteoarthritis-pain"]
}
```

### Field rules

* `kind`: `herb`, `mineral`, `formula`, `condition`, `practice`, `concept`, `tradition`.
* `status`: `draft` for AI-drafted, unreviewed topics. Only flagship topics and tradition
  overviews are seeded as `published`.
* `icon`: one of `leaf`, `root`, `flower`, `seed`, `bark`, `drop`, `heart`, `brain`, `bone`,
  `moon`, `lungs`, `stomach`, `needle`, `lotus`, `scroll`, `scale`, `flask`, `globe`, `yin`,
  `hand`, `cup`, `sun`, `wind`, `shield`.
* `names[].type`: `common`, `scientific`, `classical`, `pinyin`, `transliteration`,
  `brand_excluded` (marketing names; stored so search can *block* them).
* `i18n.en` is required with all four fields. `i18n.hi` is required for flagships and
  tradition overviews (title, tagline, summary_short, summary_full); optional elsewhere
  (title at least, if you can). All Hindi is treated as a machine draft by the app.
* `sections`: any of `classical_source`, `monograph`, `practice_notes`. Optional. Order is
  fixed by the app, not by the file. Classical quotes: only public-domain original-script
  text you are confident is genuine, short (one verse), with our own translation. If unsure,
  omit the original text and give only `translation` plus the work and chapter in `locator`.
* `claims[].claim_type`: `traditional_indication`, `clinical_effect`, `safety`, `mechanism`,
  `identity`.
* `claims[].tradition`: the tradition the claim belongs to (`modern` for research claims).
* `claims[].condition`: optional slug of a condition (topic slug or entity slug from
  `content/entities/*.json`), used by the compare view and concept map.
* `claims[].approach`: for claims on a *condition* topic, the name of the approach the
  claim is about (e.g. "CBT-I", "Ashwagandha") and optionally `approach_topic` (its topic slug).
* `claims[].badge`: `strong`, `moderate`, `limited`, `traditional_use`, `not_supported`,
  `safety_alert`. Publishing rules (enforced by the app):
  * `strong`: at least 1 tier A `systematic_review`/`guideline`, or at least 2 `rct`.
  * `moderate`: at least 1 `rct` or 1 tier A `systematic_review`/`guideline`.
  * `limited`: at least 1 human study (`rct`, `observational` or `systematic_review`).
  * `traditional_use`: at least 1 tier B `classical_text` or tier C/D source. The statement
    must not say "treats", "cures" or "proven". Phrase as "Ayurveda describes …",
    "Traditionally used for …".
  * `not_supported`: at least 1 tier A source showing no effect.
  * `safety_alert`: any non-excluded source (regulator notice, fact sheet, review).
  Draft topics may cite only fact sheets; the studio will then show which check would fail.
* `claims[].sources[].supports`: `supports`, `contradicts`, `context`.
* `edges[].relation`: `treats_traditionally`, `studied_for`, `contains`, `related_concept`,
  `same_as_in_tradition`, `interacts_with`. `to` is a topic slug or an entity slug.
* `related`: topic slugs (may reference topics written by others; unknown slugs are ignored).

## Entities: `content/entities/*.json`

Things that are linked from claims/edges but are not topics (drugs, minor conditions):
`[{ "slug": "warfarin", "kind": "drug", "canonical_name": "Warfarin", "i18n": {"hi": {"title": "वारफेरिन"}} }]`

## Learning paths: `content/paths.json`

```json
[{
  "slug": "foundations-of-ayurveda",
  "tradition": "ayurveda",
  "level": "beginner",
  "i18n": { "en": { "title": "Foundations of Ayurveda", "description": "…" }, "hi": { "title": "…", "description": "…" } },
  "lessons": [{
    "slug": "what-is-ayurveda",
    "minutes": 5,
    "topic": "tradition-ayurveda",
    "i18n": {
      "en": { "title": "…", "body": ["paragraph 1", "paragraph 2", "paragraph 3"] },
      "hi": { "title": "…", "body": ["…"] }
    },
    "quiz": [{
      "q": { "en": "…", "hi": "…" },
      "options": [{ "en": "…", "hi": "…" }, { "en": "…", "hi": "…" }, { "en": "…", "hi": "…" }],
      "answer": 0,
      "explain": { "en": "…", "hi": "…" }
    }]
  }]
}]
```

## Lexicon and glossary

* `content/lexicon.json`: `[{ "term": "Charaka Samhita", "lang": "en", "say_as": "CHUH-ruh-kuh SUM-hi-taa", "ipa": "…", "tradition": "ayurveda" }]`.
  `say_as` is the respelling the speech engine reads in place of the term.
* `content/glossary.json`: `[{ "en": "systematic review", "hi": "व्यवस्थित समीक्षा", "note": "…" }]`.
