# Ecosystem entry journeys and company data layers: design

Status: draft for owner review, 2026-12-01.
Builds on: `docs/ecosystem-graph/ECOSYSTEM_GRAPH.md` (shipped account graph)
and `docs/ROADMAP.md` Phase 7.

## 0. Decisions the owner made on 2026-12-01

| #   | Question                                | Decision                                                                                                                                 |
| --- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | What decides a user's journey?          | Reven asks for the company website and optional files, then researches the company itself. The client does as little typing as possible. |
| D2  | Where do ecosystem companies come from? | A Reven-owned internal catalog, plus a search engine the user runs to find companies to reach out to.                                    |
| D3  | Which outside data source?              | Apollo.                                                                                                                                  |
| D4  | How much person-level data?             | The user and their colleagues.                                                                                                           |

D2 and D4 change rules written in `docs/brand/PRODUCT_UNDERSTANDING.md`
(see section 7). Phase 1 does not depend on either change.

## 1. The journey, seen from the client's chair

| Step | The client does                                                                  | Reven does                                                                                                        | Time         |
| ---- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------ |
| 1    | Types the company website. Drops up to 5 PDFs (company profile, deck, brochure). | Checks the address, stores file names and checksums, reads each PDF once.                                         | 30 seconds   |
| 2    | Watches a progress screen.                                                       | Reads up to 6 pages of the website, asks Apollo for the company record, merges everything into one profile.       | 1 to 2 min   |
| 3    | Reads "Is this you?" and fixes anything wrong. Clicks **Confirm**.               | Shows each fact with its source (your website, your file, Apollo, you). Saves the edits as the client's own word. | 1 minute     |
| 4    | Lands on the Ecosystem page with a checklist built for their sector.             | Picks the checklist from the confirmed sector (section 2).                                                        | from then on |
| 5    | (Phase 2+) Sees suggested companies and searches the catalog.                    | Shows catalog companies whose sector matters to the client's sector.                                              | ongoing      |
| 6    | (Phase 4) Invites colleagues and consents to profile enrichment.                 | Records consent per person, then enriches.                                                                        | ongoing      |

A new organization lands on step 1 right after it creates its workspace. An
existing organization, and the shared pilot, sees a "Set up your company
profile" banner on `/ecosystem` until someone confirms a profile.

## 2. Company types and who matters to whom

Reven sorts every company, the client's own and every catalog entry, into one
sector. The five sectors are the beachhead list in `PRODUCT_UNDERSTANDING.md`:

`TECH_VENDOR`, `SYSTEMS_INTEGRATOR`, `BANKING_FINTECH`, `TELECOM`,
`GOVERNMENT_PPP`, plus `OTHER`.

The relevance table decides which sectors a client sees first. This is a
proposal for the owner to confirm. It lives in one config file, so changing
it needs no rebuild of the data.

| Client sector      | Sees first, in this order                                    |
| ------------------ | ------------------------------------------------------------ |
| TECH_VENDOR        | SYSTEMS_INTEGRATOR, TELECOM, BANKING_FINTECH, GOVERNMENT_PPP |
| SYSTEMS_INTEGRATOR | TECH_VENDOR, BANKING_FINTECH, GOVERNMENT_PPP, TELECOM        |
| BANKING_FINTECH    | TECH_VENDOR, SYSTEMS_INTEGRATOR, BANKING_FINTECH             |
| TELECOM            | TECH_VENDOR, SYSTEMS_INTEGRATOR, GOVERNMENT_PPP              |
| GOVERNMENT_PPP     | SYSTEMS_INTEGRATOR, TECH_VENDOR, TELECOM                     |
| OTHER              | all sectors                                                  |

Inside a sector, the existing graph engine (`coupling.ts`, `graph.ts`) forms
the clusters. It links two companies that share rare tools, positioning
words, industry codes or lists. Phase 2 runs that same engine over catalog
companies.

Phase 1 journeys (checklists on `/ecosystem`):

| Sector             | Step 1                                 | Step 2                                             | Step 3                 |
| ------------------ | -------------------------------------- | -------------------------------------------------- | ---------------------- |
| TECH_VENDOR        | Add 3 systems integrators              | Add 5 target customers (bank, telecom, government) | Add your first partner |
| SYSTEMS_INTEGRATOR | Add 3 technology vendors you implement | Add 5 clients (bank, telecom, government)          | Add your first partner |
| BANKING_FINTECH    | Add 3 technology vendors               | Add 2 systems integrators                          | Add your first partner |
| TELECOM            | Add 3 technology vendors               | Add 2 systems integrators                          | Add your first partner |
| GOVERNMENT_PPP     | Add 3 systems integrators              | Add 3 technology vendors                           | Add your first partner |
| OTHER              | Add 5 companies of any sector          | Add your first partner                             | none                   |

## 3. The five data layers

Reven stores every fact about a company with four tags: its **source**, the
**time** Reven fetched it, a **confidence** (0 to 1, when a model produced
it) and whether a **person accepted** it. The UI shows the source next to
every value, which satisfies the PRD rule against black-box recommendations.

| Layer | Name     | What it holds                                                    | Comes from                                 | Phase                |
| ----- | -------- | ---------------------------------------------------------------- | ------------------------------------------ | -------------------- |
| L1    | Declared | Website, edits, confirmed sector                                 | The client typing                          | 1                    |
| L2    | Read     | Products, who they sell to, partner types, summary               | Claude reading the website and PDFs        | 1                    |
| L3    | Bought   | Headcount, city, country, industry codes, technologies, keywords | Apollo organization enrichment             | 1                    |
| L4    | Derived  | Sector, cluster, similar companies, relevance rank               | Reven's own rules and graph engine         | 1 (sector), 2 (rest) |
| L5    | Activity | Partners, initiatives, reviews, outcomes, evidence               | The client working in Reven (exists today) | shipped              |

When two layers disagree, Reven picks the winner by this order. A later layer
never overwrites an earlier one:

- Any field: **L1 Declared** beats everything.
- Headcount, city, country, industry codes, technologies: L3 Apollo, then L2.
- Summary, products, buyer industries, partner types: L2 from a PDF, then L2
  from the website, then L3 Apollo.
- Sector: L1, then the model's suggestion (L4).

## 4. Sources and how Reven connects to them

**MCP versus API.** An MCP server lets an AI assistant use a service. The
Reven server talks to services through their HTTP APIs with keys held in
environment variables. Your team can keep using the Apollo MCP in Claude for
research. The product uses the API.

| Source        | Endpoint                                                                | Used for                                | Phase |
| ------------- | ----------------------------------------------------------------------- | --------------------------------------- | ----- |
| Apollo        | `GET /api/v1/organizations/enrich?domain=`                              | L3 facts about the client company       | 1     |
| Apollo        | `POST /api/v1/mixed_companies/search`                                   | Fill the catalog per sector and country | 2     |
| Apollo        | `GET /api/v1/organizations/enrich` (bulk, per catalog entry)            | L3 facts for catalog companies          | 2     |
| Apollo        | `POST /api/v1/mixed_people/api_search`, `POST /api/v1/people/match`     | Colleagues and contacts                 | 4     |
| Anthropic API | Messages API, model `claude-opus-5-5`, server tool `web_fetch_20260209` | Read website and PDFs into L2           | 1     |

Anthropic's servers fetch the website pages. The Reven server never fetches
an address a client typed, which removes the risk of a client pointing Reven
at an internal address.

Cost to watch: about USD 0.25 per research run on Claude (roughly 40k tokens
in, 4k out at USD 4 / 20 per million), plus 1 Apollo enrichment per company.
Phase 1 logs both per run so the first 20 runs give a real number.

## 5. People data (Phase 4, gated)

The Saudi Personal Data Protection Law covers names, titles and work history.
Phase 4 ships only after these exist:

1. A written legal review of purpose, lawful basis, and cross-border transfer
   (Apollo and Anthropic process data outside Saudi Arabia).
2. A per-person consent record: who, what, when, withdrawn when.
3. A delete path that removes a person and every fact derived from them
   within 30 days of a request.
4. A rule that person records never cross tenants. A catalog company may
   list public role titles, never another tenant's contacts.

## 6. Roadmap

| Phase | Name             | Client sees                                                                                                      | Done when                                                                                  | Blocked by                  |
| ----- | ---------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------- |
| 1     | Know the client  | Setup flow, "Is this you?" card, sector checklist on `/ecosystem`                                                | A new tenant goes from website to confirmed profile in under 3 minutes with both keys set  | API keys on CranL           |
| 2     | Reven catalog    | "Suggested for you" companies matched by sector, clustered                                                       | Catalog holds 500+ Saudi companies across the 5 sectors, each with source and refresh date | Apollo contract check (7.2) |
| 3     | Search and reach | Search bar with sector, size, city, technology filters; "Add to my ecosystem"; "Plan an intro" creates an Action | A user finds a company and creates an intro Action in under 1 minute                       | Phase 2                     |
| 4     | People           | Invite colleagues; consented profile enrichment; contacts on catalog companies                                   | Section 5 list complete and tested                                                         | Legal review (7.3)          |
| 5     | Keep fresh       | Change alerts (headcount, new technology); monthly re-enrichment; credit budget per tenant                       | Scheduled refresh runs with a per-tenant monthly credit cap                                | A job runner (7.4)          |

## 7. Rules this design changes, and the risks

1. **Non-goal change (D2).** `PRODUCT_UNDERSTANDING.md` lists "no public
   directory, open marketplace ... or automatic counterpart discovery" as a
   non-goal. D2 builds a directory. Phase 2 must record this change in
   `docs/DECISIONS.md` and keep one boundary: catalog data comes only from
   licensed or public sources, and no tenant's own data ever flows into the
   catalog.
2. **Apollo terms.** Apollo's terms restrict showing its data to third
   parties. Before Phase 2 shows catalog data to clients, the owner confirms
   in writing that the Apollo contract allows it. Phase 1 shows a client only
   Apollo facts about the client's own company.
3. **PDPL (D4).** Section 5.
4. **No job runner.** The API runs research in the same process as web
   requests. A redeploy kills a running job. Phase 1 marks a run older than
   10 minutes as interrupted and lets the client retry. Phase 5 needs a real
   scheduler.
5. **Container disk.** CranL containers lose local files on redeploy. Phase 1
   stores no uploaded file bytes: it reads each PDF at upload time and keeps
   only the extracted facts, the file name, size and SHA-256.

## 8. Deployment

- Both CranL apps (`reven-pilot`, `reven-ry`, region `riyadh-1`) build `main`
  with the repository `Dockerfile`. A merge to `main` redeploys both.
- `start.sh` applies Prisma migrations on boot, so the Phase 1 migration
  lands with the deploy.
- New environment variables, set on both apps in CranL:
  `ANTHROPIC_API_KEY`, `APOLLO_API_KEY`. With either unset, the matching
  research step reports "skipped" and the flow still works on what the
  client typed.
