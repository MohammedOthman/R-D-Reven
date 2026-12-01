# Data layers and integrations for Reven's ecosystem system of action

Research date: 2026-12-01. Method: one Exa research agent run (150 sources, 1,434 cited
pages, cost USD 0.50) plus direct checks of the Saudi sources, AWS Partner Central, Crossbeam,
MAGNiTT, the Saudi Exchange data vendors, the GTM vendors' MCP pages and SDAIA's transfer
regulation. Where a direct check contradicted the agent, this document follows the direct
check and says so.

Companion documents: `docs/superpowers/specs/2026-12-01-ecosystem-entry-journeys-design.md`
(the roadmap) and `docs/ecosystem-graph/ECOSYSTEM_GRAPH.md` (the shipped graph).

---

## Part 1. How to read this

**A system of action does four jobs.** It **sources** (finds the companies that matter to
you), **links** (shows who already connects to whom), **manages** (runs the outreach, the
meetings, the paperwork), and **proves** (records what happened, with consent and evidence).
Reven already does the fourth job well: Partner, Partnership, Initiative, Review, Decision,
Evidence and Outcome all exist. The data layers below feed the first three jobs and protect
the fourth.

**API and MCP mean different plugs.** An API lets Reven's own server ask a provider for data
on a schedule, with your company's key, and store the answer. An MCP server lets an AI
assistant (Claude inside Reven, or your team's Claude) ask the same provider questions in
plain language during a conversation. Reven needs the API for anything it stores, shows to
many users, or refreshes every month. The MCP earns its place for one-off research and for
AI features where a person asks a question and reviews the answer.

**Labels on each source:**

- **MCP: official** means the vendor itself publishes the server. **MCP: none confirmed**
  means the research found no vendor-published server; a community one may exist.
- **API** says whether a documented public API exists, and whether you need a contract.
- **Access** is free, freemium (free tier, paid above it), paid, partner-only (you must
  join a program), or government (you register as an entity).
- **Saudi/GCC** rates coverage: strong, partial, weak, or unverified.

**Three rules apply to every paid data source below:**

1. **Redistribution.** Most data vendors let you use their data inside your own product
   for your own users, and forbid reselling it or exposing it through your own API. Q4 (a
   Saudi Exchange data vendor) states this in its FAQ: display inside your product is fine,
   redistribution needs an Enterprise agreement. Read each contract before a catalog shows
   vendor data to every Reven client.
2. **Personal data leaves Saudi Arabia.** Most vendors below process data in the US or EU.
   SDAIA has published no list of adequate countries, so, according to Stephenson Harwood
   (November 2026), every transfer today must use the safeguards route: standard contractual
   clauses, binding common rules, or a certificate. Article 7 of SDAIA's transfer regulation
   requires a written risk assessment before you transfer personal data outside the Kingdom
   on a continuous basis.
3. **Provenance.** Reven's own PRD rule says every derived fact stores its source,
   calculation version and refresh date. Keep that rule for every source in this document,
   so a user can always see where a fact came from.

---

## Part 2. The 23 data layers

The layers follow the four jobs. Each layer names the question it answers for a Reven user,
what it holds, a Saudi example, and the Reven record it attaches to.

### Job 1: Source (find the companies that matter)

**Layer 1. Company identity and registries.** This layer answers "Is this a real company,
and which legal entity am I dealing with?" It holds the legal name, registration number,
legal form, status (active, suspended, struck off), registered address, capital and the
activities the company is licensed for. In Saudi Arabia the source of truth is the
Commercial Registration (CR) at the Ministry of Commerce, which Wathq exposes. Example: a
client adds "Example Systems". Wathq confirms CR 1010xxxxxx is active, an LLC in Riyadh,
licensed for ISIC 6201 (software development), with SAR 5 million paid-up capital. Reven
attaches this to `Account` and `Partner` as a verified identity. Every other layer joins on
this one, so a wrong identity here poisons everything above it. Refresh: on creation, then
yearly or when a status check fails.

**Layer 2. Firmographics and sector taxonomy.** This layer answers "How big is this
company, where does it work, and which sector does it belong to?" It holds headcount,
revenue band, headquarters, branch countries, industry codes (NAICS, ISIC, SIC) and
positioning keywords. It drives the sector sorting from the roadmap (technology vendor,
systems integrator, bank or fintech, telecom, government or PPP). Example: Apollo reports
240 staff and NAICS 541512; Reven maps that to "systems integrator". It attaches to
`Account.headcount`, `Account.industryCodes` and the new `sector` field. Refresh: quarterly.

**Layer 3. Technographics.** This layer answers "Which software does this company run, and
which technology partners does that imply?" It holds installed products (SAP, Salesforce,
Oracle, AWS, Azure), spend estimates and adoption dates. It powers the strongest signal in
the shipped graph: two companies that share a rare tool. Example: a bank that runs Temenos
and has just adopted Snowflake is a fit for an integrator certified on both. It attaches to
`Account.technologies`. Refresh: monthly, because adoption changes are themselves signals.

**Layer 4. Funding and financials.** This layer answers "Does this company have money to
spend, and is it growing?" It holds funding rounds, investors, valuations, listed-company
financial statements, dividends and stock-exchange announcements. In the Gulf it splits
in two: listed companies (Saudi Exchange, ADX, DFM) publish audited figures, and private
startups appear in MAGNiTT, Crunchbase and Dealroom. Example: a fintech closes a Series B
led by STV; within days it will need a core banking integrator. It attaches to `Account`
as dated facts. Refresh: weekly for rounds and announcements, quarterly for financials.

**Layer 5. Hiring and skills signals.** This layer answers "What is this company about to
build?" Job posts reveal plans months before press releases. Twelve open roles for "SAP
S/4HANA consultant" mean an ERP migration. A first "Head of Partnerships" hire means the
company will soon start building a partner program. It holds role titles, counts, locations and required skills. It
attaches to `Account` as dated signals. Refresh: weekly.

**Layer 6. Procurement and tenders.** This layer answers "Which government deals are open,
and who could bid on them together?" In Saudi Arabia, government spending flows through
Etimad. It holds tender titles, issuing agencies, deadlines, values, bill-of-quantity
tables and past contract awards by supplier. This layer matters for your clients because
many deals need a consortium: a vendor, an integrator and a local partner. Example: a
ministry tender for a data platform needs a cloud provider plus a certified integrator; Reven
can propose the pairing from the client's partner list. It attaches to a new `Opportunity`
or `Initiative`. Refresh: daily.

**Layer 7. News and events.** This layer answers "What just happened that gives me a reason
to call?" It holds press releases, executive moves, product launches, awards, and event
participation (LEAP, GITEX, Money20/20 Middle East). Example: a telecom announces a 5G
private-network unit; its integrators and device vendors all gain a reason to talk. It
attaches to `Account` as dated events and feeds the "why now" line in an intro draft.
Refresh: daily.

**Layer 8. Intent and buying signals.** This layer answers "Who is researching what I sell
right now?" It holds topic surges (a company's staff reading about "core banking
modernization" across many sites), review-site visits, community activity and website
visits. Coverage in the Gulf is thin for most intent vendors, so treat this layer as a
bonus, not a foundation. It attaches to `Account` as scores with a date and a topic.
Refresh: weekly.

**Layer 9. Web and digital footprint.** This layer answers "What does this company say
about itself, and how visible is it?" It holds website text, product pages, partner-logo
walls, customer case studies, search rankings, traffic estimates and office locations on a
map. A partner-logo wall is free relationship data: when a vendor lists an integrator as
"Gold partner", that is a public edge for the graph. It attaches to `CompanyProfileFact`
with source `WEBSITE`. Refresh: monthly.

**Layer 10. Reviews and reputation.** This layer answers "Is this company good at what it
claims, and who does the market compare it with?" It holds product ratings, reviewer
industries, competitor sets and category leaders. Example: G2 lists the five products a
buyer compares against yours; the vendors that integrate with all five are natural
partners. It attaches to `Account` and `Partner` as reputation facts. Refresh: quarterly.

**Layer 11. Macroeconomic and trade context.** This layer answers "Which sectors and
countries should I prioritise this year?" It holds official statistics (GDP by sector, SME
counts, credit growth, imports by product) from GASTAT, SAMA, Monsha'at, the GCC open data
portals, the World Bank, the IMF and UN Comtrade. Reven does not need it for daily work. It
helps a client's leadership choose which sector journey to invest in. It attaches to
reports, not to individual records. Refresh: when the source publishes.

### Job 2: Link (show who connects to whom)

**Layer 12. Relationships and ownership.** This layer answers "Who owns whom, and which
companies sit in the same group?" It holds parent and subsidiary links, beneficial owners,
shareholders and board seats. In the Gulf, group structure decides access: a PIF portfolio
company, an Aramco affiliate or an Al Rajhi group company often buys through group-level
relationships. Example: two "unrelated" prospects share the same parent; one warm
introduction can open both. It attaches to the `EcosystemEdge` read model sketched in
`ECOSYSTEM_GRAPH.md` as `OWNS` edges. Refresh: yearly, plus on registry change.

**Layer 13. Partner programs and marketplaces.** This layer answers "Which programs is this
company in, at which tier, and which co-sell deals are open?" It holds program memberships
(AWS, Microsoft, Google Cloud, SAP, Oracle), tiers and competencies, marketplace listings,
co-sell opportunities, referrals and funding programs. Hyperscalers run the largest
partner economies in the region, and their partner portals expose deals through APIs.
Example: an AWS partner receives an ACE referral for a Saudi retailer; Reven creates the
matching Initiative and tracks it to a verified Outcome. It attaches to `Partner`,
`Partnership` and `Initiative`. Refresh: daily for opportunities, monthly for tiers.

**Layer 14. Account mapping and overlap.** This layer answers "Which of my target accounts
does my partner already sell to?" It holds the overlap between your customer and prospect
lists and each partner's lists, computed without either side seeing the other's full list.
This is the core of ecosystem-led growth and the S1 gate in `ECOSYSTEM_GRAPH.md`: it needs
Reven's Share Grant mechanism. Crossbeam runs this as a service; Reven can either connect
to it or build its own matching on top of Share Grant. It attaches to `AccountPartnerLink`
and to overlap edges. Refresh: daily.

**Layer 15. People and contacts.** This layer answers "Who is the right person, and how do I
reach them?" It holds names, titles, seniority, department, work email, phone, and
employment history. The history powers "talent flow" edges: a person who moved from
company A to company B links them. This layer carries the heaviest legal load in the whole
system. Saudi PDPL applies to every field above, consent and deletion paths are mandatory
(roadmap Phase 4), and contacts never cross from one tenant to another. It attaches to a
future `Contact` record, owned by one tenant. Refresh: monthly, plus email verification
before every outreach batch.

### Job 3: Manage (run the work)

**Layer 16. CRM and PRM system of record.** This layer answers "What does my company already
know about this account and this partner?" It holds the client's own accounts,
opportunities, deal stages, owners and partner records in Salesforce, HubSpot, Dynamics or
a partner relationship management tool (PRM) such as PartnerStack or Impartner. Reven's
product rules say it is not a CRM replacement, so this layer is a sync: Reven reads
accounts and opportunities, and writes back intros, initiatives and verified outcomes. It
attaches to `Account`, `Partner` and `Initiative` through `ImportBatch` today and a live
connector in v3. Refresh: hourly or by webhook.

**Layer 17. Communication and outreach.** This layer answers "What did we send, who
replied, and what happens next?" It holds emails, sequences, WhatsApp messages, chat
threads and support tickets. In Saudi B2B, WhatsApp carries a large share of real
partnership conversation, so the WhatsApp Business Platform matters more here than in
Europe. Reven records the activity as an `Action` with evidence; it never sends a message
without a person approving it (the "intro drafter" rule in `ECOSYSTEM_GRAPH.md`). Refresh:
real time by webhook.

**Layer 18. Meetings and calendar.** This layer answers "Did the intro meeting happen, and
what was agreed?" It holds meeting times, attendees, recordings, transcripts, summaries
and action items. A transcript is strong evidence for Reven's `Evidence` record, and its
action items map to `Action` rows. It attaches to `Review`, `Action` and `Evidence`.
Refresh: after each meeting.

**Layer 19. Documents and contracts.** This layer answers "Which agreement covers this
partnership, and is it signed?" It holds NDAs, partner agreements, proposals, signature
status and the files themselves. Reven's `Agreement` and `AgreementVersion` records hold
the metadata; the files stay in the client's Drive, SharePoint or Box, and the signature
status comes from DocuSign or Acrobat Sign. Refresh: by webhook on signature events.

**Layer 20. Forms, surveys and partner intake.** This layer answers "What did the partner
tell us when they applied, and how satisfied are they?" It holds partner applications,
onboarding questionnaires and satisfaction scores. It feeds `Partnership.health` with
something better than a manager's guess. Refresh: on submission.

### Job 4: Prove and govern

**Layer 21. Consent, identity and compliance.** This layer answers "Are we allowed to hold
and use this data, and is this counterparty safe to work with?" It holds consent records
(who agreed, to what, when, withdrawn when), sanctions and politically-exposed-person
screening, verified sign-in (Nafath for Saudi individuals), and e-invoicing compliance
(ZATCA) for clients who invoice partners. This layer does not make Reven compliant by
itself; a lawyer's review does. It gives the lawyer something to check. Refresh: real time
for consent, monthly for screening.

**Layer 22. AI research and reading.** This layer answers "Can a machine read the public
web and the client's files and turn them into facts a person can check?" It holds search
results, page text, extracted fields and citations. Phase 1 of the roadmap already uses
Claude's web fetch for this. The sources here add search indexes and cleaner page
extraction. Every fact this layer produces carries a confidence score and waits for a
person to accept it. Refresh: on demand.

**Layer 23. Integration and warehouse.** This layer answers "How does data move between
Reven, the client's tools and the data vendors?" It holds workflow automations (Zapier,
Make, n8n), event pipelines (Segment) and analytical warehouses (Snowflake, BigQuery)
where large clients keep their own partner revenue data. It matters for enterprise sales:
a bank will want Reven's verified outcomes in its own warehouse. Refresh: continuous.

Reven's own layer sits on top of all 23: **activity and outcome**. Partners, initiatives,
reviews, decisions, evidence and verified outcomes already exist in the product. No vendor
sells this layer, and it is the reason the other 23 are worth collecting.

---

## Part 3. The 150 sources, by layer

### Layer 1. Company identity and registries (6)

**1. Wathq** (Saudi Ministry of Commerce). API: yes, documented. MCP: none confirmed.
Access: paid per lookup, 100 free trial lookups over 30 days, prepaid packages from SAR
5,000. Saudi/GCC: strong.
Wathq returns a company's official CR record: trade name, status, legal form, capital,
owners, managers, branches, national address and licensed ISIC activities. Prices run per
call: SAR 12 for the full record, SAR 5 each for owners, managers or branches, and status
checks cost nothing. Reven should call it once per Saudi company, cache the result, and
re-check status for free each month. It is the only source in this list that gives legal
certainty about a Saudi entity.
Source: https://developer.wathq.sa/en/Pricing

**2. Dubai Pulse** (Dubai government data). API: limited, credentials per dataset. MCP:
none confirmed. Access: free or by grant. Saudi/GCC: partial (Dubai only).
Dubai Pulse publishes Department of Economy and Tourism licence datasets, including licence
partners, through query APIs. Use it to verify a Dubai-licensed partner or prospect when a
Saudi client expands into the UAE.
Source: https://www.dubaipulse.gov.ae/data/ded-licenses/ded_license_partners-open-api

**3. UAE National Economic Register.** API: not confirmed. MCP: none confirmed. Access:
government. Saudi/GCC: strong for UAE.
A public search for UAE business licences, activities and trade names across all
emirates. Without a confirmed API, Reven can only link users to the search page for manual
verification.
Source: https://u.ae/en/information-and-services/business/important-digital-services/national-economic-register/

**4. Abu Dhabi Open Data.** API: limited. MCP: none confirmed. Access: free. Saudi/GCC:
strong for Abu Dhabi.
Machine-readable Abu Dhabi government datasets. It adds public-sector context for clients
selling into Abu Dhabi entities, not company-level records.
Source: https://data.abudhabi/opendata/

**5. OpenCorporates.** API: yes. MCP: none confirmed. Access: freemium; commercial use
paid. Saudi/GCC: partial.
The largest open database of company registrations worldwide, with filings, officers and
the source registry for every fact. Use it to verify the non-Saudi parents and
subsidiaries of your clients' partners. Check per-country coverage before relying on it
for any GCC state.
Source: https://api.opencorporates.com/documentation/API-Reference

**6. UK Companies House.** API: yes. MCP: none confirmed. Access: free. Saudi/GCC: weak.
Full UK company profiles, officers, filings and persons with significant control. Many
Gulf groups hold UK holding companies and many global vendors run their Middle East
business from UK entities, so this source fills ownership gaps cheaply.
Source: https://developer.company-information.service.gov.uk/

### Layer 2. Firmographics and sector taxonomy (1)

Apollo, ZoomInfo, People Data Labs and Cognism (Layer 15) also return firmographics.
They sit under people because their pricing and legal load come from contact data.

**7. Dun & Bradstreet.** API: yes. MCP: official. Access: paid, credit-tracked.
Saudi/GCC: partial.
D&B gives each company a D-U-N-S number and returns firmographics, corporate family trees,
payment behaviour and risk scores. Its family-tree data is among the best available for
"who owns whom" across borders. Banks and government buyers already use D-U-N-S numbers in
supplier onboarding, so storing it on `Account` makes Reven's records easy to match.
Source: https://dnb.ai/getting-started/mcp.html

### Layer 3. Technographics (7)

**8. BuiltWith.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
BuiltWith scans websites and reports the technologies behind them, with first-seen and
last-seen dates. It sees web-facing tools (analytics, e-commerce, hosting, marketing) well
and back-office systems (ERP, core banking) poorly. Use it to find every Saudi retailer
running a given e-commerce platform, then match them to integrators certified on it.
Source: https://api.builtwith.com/mcp-api

**9. HG Insights.** API: yes. MCP: official, early access. Access: paid. Saudi/GCC:
partial.
HG estimates installed enterprise software and IT spend by category, including back-office
systems BuiltWith cannot see. It is the strongest technographic source for enterprise
accounts and the most expensive. Consider it once Reven sells to large vendors that
already pay for it.
Source: https://data-docs.hginsights.com/v2/guides/explore-the-api

**10. Wappalyzer.** API: yes. MCP: official, read-only, Business plan. Access: paid.
Saudi/GCC: partial.
Wappalyzer gives website technology lookups like BuiltWith at lower cost, plus company and
email lookups. It is the cheaper option for Phase 2's catalog technology tags.
Source: https://www.wappalyzer.com/docs/api/

**11. TheirStack.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
TheirStack infers technology use from job posts: a company hiring "Salesforce Admin" runs
Salesforce. This reaches back-office systems at a fraction of HG's price and doubles as a
hiring signal (Layer 5).
Source: https://theirstack.com/en/docs/mcp

**12. GitHub.** API: yes. MCP: official (GitHub publishes `github/github-mcp-server`; the
agent marked this unknown). Access: freemium. Saudi/GCC: partial.
Public repositories, organizations and contributors. A vendor's public SDKs and
integrations show which platforms it already connects to. That gives Reven
`INTEGRATES_WITH` edges at no cost.
Source: https://docs.github.com/en/rest

**13. GitLab.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
GitLab returns the same kind of signal as GitHub for companies that host their code there.
Several Gulf government and enterprise engineering teams self-host GitLab, so its public
project data is limited; treat it as a secondary source.
Source: https://docs.gitlab.com/user/model_context_protocol/mcp_server/

**14. Stack Exchange.** API: yes. MCP: none confirmed. Access: free. Saudi/GCC: weak.
Questions and answers by technology tag. It shows which tools developers struggle with,
which helps a vendor pick integration partners. Low priority for Reven.
Source: https://api.stackexchange.com/docs

### Layer 4. Funding and financials (12)

**15. Saudi Exchange (Tadawul) market data.** Official API: not public; Tadawul licenses
data through approved information providers. MCP: none from Tadawul. Access: paid,
licensed. Saudi/GCC: strong.
Prices, issuer data and announcements for all 376 companies listed on the main market and
Nomu. Two approved providers expose it to developers. **Q4** (q4.sa) offers a REST API,
webhooks for new filings and an MCP server, with financial statements traced to the
printed page. **SAHMK** (sahmk.sa) offers quotes, history and financial statements. Both
allow display inside your product and require a separate agreement for redistribution.
Source: https://q4.sa/q4-api

**16. MAGNiTT.** API: yes, by commercial package. MCP: offered as a metered connector.
Access: paid. Saudi/GCC: strong for startups.
MAGNiTT is the reference database for MENA venture funding: 36,195 company profiles, 24,240
funding rounds and 8,182 investors (its own figures). One of its listed use cases is a
technology company finding startups interested in cloud partnerships, which is close to
your own use case. It covers Saudi startups far better than Crunchbase.
Source: https://knowledgebase.magnitt.com/platform/api-data-feeds

**17. Dubai Financial Market.** API: limited. MCP: official. Access: freemium and paid.
Saudi/GCC: partial.
DFM index and issuer data, plus an official MCP server. Use it for UAE-listed prospects.
Source: https://www.dfm.ae/investing/services/mcp

**18. Abu Dhabi Securities Exchange.** API: limited. MCP: official, authenticated. Access:
paid by plan. Saudi/GCC: partial.
ADX issuer disclosures, corporate actions and market data through an official MCP
endpoint. Use it for Abu Dhabi-listed prospects.
Source: https://www.adx.ae/en/market-data-services/model-context-protocol/adx-mcp-features

**19. Bahrain Bourse.** API: not public; licensed vendors. MCP: none confirmed. Access:
paid. Saudi/GCC: strong for Bahrain.
Market data for Bahrain-listed issuers, including many regional banks. Low priority unless
a client targets Bahraini banks.
Source: https://bahrainbourse.com/en/Products%20and%20Services/InfoServices/market-data

**20. Qatar Stock Exchange.** API: yes, by subscription. MCP: none confirmed. Access:
paid. Saudi/GCC: strong for Qatar.
Market, ownership and trading data under a market-data agreement. The ownership data
helps map Qatari group structures.
Source: https://www.qe.com.qa/other-data-products

**21. Boursa Kuwait.** API: through licensed vendors. MCP: none confirmed. Access: paid.
Saudi/GCC: strong for Kuwait.
Market data, financial statements and announcements for Kuwaiti issuers.
Source: https://www.boursakuwait.com.kw/en/data-and-research/data-and-research-overview/data-and-research/

**22. Muscat Stock Exchange.** API: through ICE Data Services. MCP: none confirmed.
Access: paid. Saudi/GCC: strong for Oman.
Omani issuer and index data, distributed by ICE. Low priority.
Source: https://developer.ice.com/fixed-income-data-services/catalog/muscat-stock-exchange-msx

**23. SEC EDGAR.** API: yes. MCP: none confirmed. Access: free. Saudi/GCC: weak.
US filings for every US-listed company. Global vendors that partner with your clients
(Oracle, Salesforce, ServiceNow) report regional revenue, partner programs and
acquisitions here. Free and useful for vendor-side research.
Source: https://www.sec.gov/about/developer-resources

**24. Crunchbase.** API: yes, licensed. MCP: official. Access: paid. Saudi/GCC: partial.
Funding rounds, investors, acquisitions and people for startups worldwide. Strong for
global vendors and weaker than MAGNiTT for Saudi startups. Use it alongside MAGNiTT, not
in place of it.
Source: https://data.crunchbase.com/docs/mcp-developer-reference

**25. PitchBook.** API: yes, separate contract. MCP: none confirmed. Access: paid.
Saudi/GCC: partial.
Private-market deals, valuations and investor data at institutional depth. Expensive and
built for investors; Reven does not need it unless a client is a fund.
Source: https://pitchbook.com/help/PitchBook-api

**26. Dealroom.** API: yes. MCP: official beta. Access: paid. Saudi/GCC: partial.
Startup, investor and ecosystem data with a strong taxonomy of sectors and technologies.
Several governments use Dealroom to map their national startup ecosystems, which makes it
relevant to your government and PPP clients.
Source: https://developers.dealroom.co/

### Layer 5. Hiring and skills signals (6)

**27. Greenhouse.** API: yes, customer-authorized. MCP: official. Access: partner-only.
Saudi/GCC: partial.
Greenhouse is an applicant tracking system. Its public job-board endpoint shows open roles
for companies that use it, and its private API only serves the company's own data. For
Reven, the public job board is the useful part.
Source: https://harvestdocs.greenhouse.io/docs/authentication

**28. Lever.** API: yes, customer-authorized. MCP: none confirmed. Access: partner-only.
Saudi/GCC: partial.
Same role as Greenhouse for companies that use Lever. Public postings give hiring signals.
Source: https://hire.lever.co/developer/documentation

**29. Ashby.** API: yes. MCP: official. Access: partner-only. Saudi/GCC: partial.
Same role, with a public job-posting endpoint. Popular with fast-growing startups.
Source: https://developers.ashbyhq.com/reference/introduction

**30. Workable.** API: not confirmed. MCP: official. Access: partner-only. Saudi/GCC:
partial.
Workable is common among mid-size Gulf companies. Its MCP serves the connected account's
own data only, so it helps a client manage its own hiring, not research others.
Source: https://help.workable.com/hc/en-us/articles/39415735712407-Using-the-Workable-MCP-server-to-connect-to-AI-assistant

**31. Adzuna.** API: yes, keyed. MCP: none confirmed. Access: freemium. Saudi/GCC:
partial.
An aggregator of job ads with salary and trend data. Check whether Adzuna covers Saudi
Arabia in its country list before building on it.
Source: https://developer.adzuna.com/overview

**32. Jooble.** API: yes, keyed per country domain. MCP: none confirmed. Access: freemium
and partner. Saudi/GCC: unverified.
A job-search aggregator with regional domains. Validate the Saudi domain's coverage first.
Source: https://help.jooble.org/en/support/solutions/articles/60001448238-rest-api-documentation

### Layer 6. Procurement and tenders (1)

**33. Etimad** (Saudi Ministry of Finance, NCGR). API: yes, by subscription and approval.
MCP: none confirmed. Access: government and partner. Saudi/GCC: strong.
Etimad's developer portal offers Contracts Plus (past and current government contracts by
supplier CR number), salary certificates for lenders, and an Open Data API for aggregated
procurement datasets. It has **no official live tender feed**. Reven can use Contracts
Plus to show which government contracts a partner has won, which is a strong
credibility signal. For live tenders, a third party called **Tenders Alerts**
(docs.tendersalerts.com) aggregates Etimad tenders into a REST API with tender documents,
quantity tables and agency contacts. Confirm its terms of use and legal standing before
relying on it.
Source: https://apiportal.etimad.sa/en/docs/introduction

### Layer 7. News and events (5)

**34. NewsAPI.** API: yes. MCP: none confirmed (NewsAPI.ai is a different company).
Access: freemium. Saudi/GCC: partial.
A search API over articles from thousands of outlets. Arabic-language Gulf outlets are
patchy, so pair it with a search engine (Layer 9) for Saudi news.
Source: https://newsapi.org/docs

**35. GDELT.** API: GDELT announced a free DOC 2.0 API; the agent could not confirm
current terms. MCP: none confirmed. Access: free. Saudi/GCC: unverified.
GDELT monitors world news in over 100 languages, including Arabic, and tags events,
organizations and tone. Test it before committing; if it works, it is the cheapest Arabic
news source in this list.
Source: https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/

**36. Eventbrite.** API: limited since 2019. MCP: none confirmed. Access: partner.
Saudi/GCC: partial.
Event listings and organizers. Major Saudi B2B events (LEAP, Future Investment Initiative)
use their own ticketing, so Eventbrite covers smaller meetups and workshops.
Source: https://www.eventbrite.com/platform/docs/api-basics

**37. Ticketmaster Discovery.** API: yes. MCP: none confirmed. Access: free. Saudi/GCC:
weak.
Consumer events and venues. It has little B2B value; the research agent included it to
reach 150. Skip it.
Source: https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/

**38. Meetup.** API: yes, GraphQL, Meetup Pro. MCP: none confirmed. Access: paid.
Saudi/GCC: partial.
Professional and developer community groups. Useful to find the Riyadh AWS user group or a
fintech meetup where a client can meet partners in person.
Source: https://www.meetup.com/graphql/guide/

### Layer 8. Intent and buying signals (6)

**39. Bombora.** API: yes, for customers and partners. MCP: none confirmed. Access:
partner-only. Saudi/GCC: unverified.
Bombora's Company Surge shows which companies read about a topic more than usual, based on
a co-op of B2B publishers. Gulf coverage depends on which local sites join that co-op, and
the research found no evidence they do. Ask Bombora for a Saudi coverage sample before you
buy.
Source: https://developer.bombora.com/

**40. 6sense.** API: yes, by package. MCP: official, read-only. Access: paid. Saudi/GCC:
partial.
An account-based platform that combines intent, firmographics and predictive scoring.
Relevant if a client already uses 6sense; Reven would read its scores rather than buy them.
Source: https://support.6sense.com/docs/6sense-model-context-protocol-mcp-1

**41. Common Room.** API: yes. MCP: official, read and write. Access: paid. Saudi/GCC:
partial.
Common Room collects signals from a company's own community, product usage, website and
social channels, and identifies the people and companies behind them. For a vendor client
it answers "which partner's staff are active in our community?".
Source: https://www.commonroom.io/docs/using-common-room/mcp-server/

**42. PredictLeads.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Structured company events from public sources: job openings, technology changes,
financing, news and, notably, **connections between companies** (customers, partners,
vendors named on websites). That last dataset is ready-made edge data for Reven's graph.
Source: https://predictleads.com/data_delivery

**43. TechTarget Priority Engine.** API: feeds and integrations, no public API confirmed.
MCP: none confirmed. Access: partner-only. Saudi/GCC: unverified.
Intent from TechTarget's own technology publications. Delivered through CRM or file feeds.
Low priority for Reven.
Source: https://www.informatechtarget.com/wp-content/uploads/2024/08/TTGT_Priority-Engine_Account-Intent-Feeds_Technical-1-pager.pdf

**44. Unify.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
A go-to-market platform that combines signals, enrichment and sequences. It competes with
parts of Reven's future outreach layer; read its product as a reference design rather than
a data source.
Source: https://docs.unifygtm.com/developers/introduction

### Layer 9. Web and digital footprint (21)

**45. Google Maps Places.** API: yes. MCP: official. Access: paid per request. Saudi/GCC:
strong.
Business locations, categories, opening hours, ratings and websites. Google Maps lists
many Saudi SMEs that have no meaningful web presence. Use it to find branch footprints and
to fill the catalog with local companies by category and city.
Source: https://developers.google.com/maps/documentation/places/web-service/reference/rest

**46. OpenStreetMap Overpass.** API: yes. MCP: none official. Access: free, rate-limited.
Saudi/GCC: strong for places, varied for businesses.
Open map data with business tags. Free, but local business coverage depends on volunteers.
A backup to Google Maps.
Source: https://wiki.openstreetmap.org/wiki/Overpass_API

**47. GeoNames.** API: yes. MCP: none confirmed. Access: freemium. Saudi/GCC: strong.
Standard place names, coordinates and hierarchies in English and Arabic. Use it to clean
"Riyadh", "الرياض" and "Ar Riyad" into one city value so filters work.
Source: https://www.geonames.org/export/web-services.html

**48. Similarweb.** API: yes, by subscription. MCP: official. Access: paid. Saudi/GCC:
partial.
Website and app traffic, audience geography and competitor sets. It tells a vendor client
whether a prospective reseller's site actually reaches Saudi buyers.
Source: https://developers.similarweb.com/docs/similarweb-mcp

**49. Coresignal.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Large datasets of public company, employee and job records collected from the web. It
powers headcount trends and talent-flow edges. It carries the same personal-data load as
Layer 15.
Source: https://docs.coresignal.com/integrations/coresignal-mcp

**50. Google Custom Search JSON API.** API: closed to new customers; existing access ends
1 January 2027. Do not plan on it.
Source: https://developers.google.com/custom-search/v1/overview

**51. Bing Web Search.** API: retired. Do not plan on it.
Source: https://learn.microsoft.com/en-us/previous-versions/bing/search-apis/bing-web-search/

**52. Brave Search API.** API: yes. MCP: official. Access: paid. Saudi/GCC: strong.
An independent web index with Saudi Arabia as a supported country and Arabic language
support. It is the practical replacement for Google and Bing search APIs in Reven's
research engine.
Source: https://api-dashboard.search.brave.com/documentation

**53. SerpApi.** API: yes. MCP: official. Access: freemium. Saudi/GCC: strong.
Returns structured results from Google, Bing, Brave and others, localized to Saudi Arabia.
Use it when you need what a Saudi user sees on Google, for example "top ERP integrators in
Riyadh".
Source: https://serpapi.com/search-api

**54. DataForSEO.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Search rankings, keyword volumes and competitor visibility. It measures which vendors own
a category in Saudi search, a proxy for market presence.
Source: https://docs.dataforseo.com/v3/

**55. Diffbot.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Diffbot reads the web into a Knowledge Graph of organizations, people, articles and their
relationships. It can return a company's subsidiaries, investors and executives in one
query. Test Saudi coverage with 20 known companies before buying.
Source: https://www.diffbot.com/docs/interfaces/api

**56. Apify.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
A marketplace of ready-made scrapers ("Actors"). Useful for one-off collection, such as
the exhibitor list of a Saudi trade show. Check each target site's terms before you scrape.
Source: https://docs.apify.com/mcp

**57. Browserbase.** API: yes. MCP: official. Access: freemium. Saudi/GCC: unverified.
Hosted browsers for AI agents. Infrastructure, not data: use it if Reven's research engine
must read pages that need JavaScript or a login the client provides.
Source: https://docs.browserbase.com/reference/api/overview

**58. Browserless.** API: yes. MCP: official. Access: freemium. Saudi/GCC: unverified.
Same role as Browserbase. Pick one of the two.
Source: https://docs.browserless.io/rest-apis/intro

**59. Zyte.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Web extraction with country-specific fetching. Same role as the scrapers below.
Source: https://docs.zyte.com/zyte-web-data/mcp.html

**60. ScrapingBee.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Scraping with JavaScript rendering and country targeting.
Source: https://www.scrapingbee.com/documentation/

**61. ScraperAPI.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Scraping with proxies and geotargeting at pipeline scale.
Source: https://docs.scraperapi.com/integrations/llm-integrations/mcp-server

**62. Oxylabs.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
High-volume search-and-scrape with geographic controls. Enterprise pricing.
Source: https://developers.oxylabs.io/ai-workflows/mcp

**63. npm Registry.** API: yes. MCP: none confirmed. Access: free. Saudi/GCC: partial.
Package downloads and metadata. A vendor's SDK downloads show developer adoption. Low
priority.
Source: https://api-docs.npmjs.com/

**64. Bright Data.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Bright Data combines scraping, search results and ready-made datasets (including company
datasets) behind one account. If Reven needs one web-collection vendor, Bright Data covers
the most ground.
Source: https://docs.brightdata.com/products/mcp-server/overview.md

**65. Firecrawl.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Turns a website into clean text, crawls whole sites and monitors pages for changes. A
direct fit for the Phase 1 "read the client's website" step if Reven ever moves that step
off Claude's built-in web fetch, and for monitoring partner sites for new logos.
Source: https://docs.firecrawl.dev/mcp-server

### Layer 10. Reviews and reputation (1)

**66. G2.** API: yes, by organization access. MCP: official. Access: partner and
Enterprise for intent. Saudi/GCC: partial.
Product reviews, categories, competitor sets and buyer intent from G2 visitors. For a
vendor client, G2's competitor list shows which adjacent products buyers evaluate, and the
vendors that integrate with all of them are partner candidates.
Source: https://documentation.g2.com/docs/g2-mcp-server

### Layer 11. Macroeconomic and trade context (12)

**67. Monsha'at** (Saudi SME authority). API: yes, documented guide. MCP: none confirmed.
Access: free, government. Saudi/GCC: strong.
SME programs, ecosystem information and open datasets. Monsha'at runs programs that
connect SMEs with large companies and government buyers; that makes it a channel as well
as a data source.
Source: https://www.monshaat.gov.sa/en/node/224157

**68. Saudi Open Data portal.** API: limited, per dataset. MCP: none confirmed. Access:
free. Saudi/GCC: strong.
The national portal for government datasets. Quality and format vary by agency.
Source: https://my.gov.sa/en/content/open-data

**69. Saudi Central Bank (SAMA) statistics.** API: yes. MCP: none confirmed. Access: free.
Saudi/GCC: strong.
Monetary and banking statistics through an official API. It sizes the banking and fintech
journey for clients targeting banks. It gives no access to bank customer data.
Source: https://www.sama.gov.sa/en-US/Statistics/pages/summary.aspx

**70. GASTAT** (General Authority for Statistics). API: yes. MCP: none confirmed. Access:
free. Saudi/GCC: strong.
National accounts, business counts, SME statistics and sector indicators. It is the
official source for "how many companies work in sector X in region Y".
Source: https://dp.stats.gov.sa/opendata

**71. Bahrain Open Data.** API: yes. MCP: none confirmed. Access: free. Saudi/GCC: strong
for Bahrain.
Source: https://www.data.gov.bh/api-console/explore/v2.1/

**72. Qatar Open Data.** API: yes. MCP: none confirmed. Access: free. Saudi/GCC: strong for
Qatar.
Source: https://www.data.gov.qa/api-console/explore/v2.1/

**73. Oman Open Data.** API: yes (SDMX). MCP: none confirmed. Access: free. Saudi/GCC:
strong for Oman.
Source: https://data.gov.om/fhnkbdc/get-data-pivot-api?lang=en

**74. Kuwait open data.** API: not confirmed. MCP: none confirmed. Saudi/GCC: unverified.
The research could not find a working Kuwaiti national data API. Skip it until one exists.
Source: https://www.boursakuwait.com.kw/en/data-and-research/data-and-research-overview/data-and-research/

The four portals above (71 to 74) matter only when a client expands beyond Saudi Arabia.
They give country statistics, not company records.

**75. World Bank.** API: yes. MCP: none confirmed. Access: free. Saudi/GCC: partial.
Development reports and country indicators.
Source: https://documents.worldbank.org/en/publication/documents-reports/api

**76. IMF.** API: yes (SDMX). MCP: none confirmed. Access: free. Saudi/GCC: partial.
Macroeconomic time series for every GCC state.
Source: https://data.imf.org/en/Resource-Pages/IMF-API

**77. OECD.** API: yes. MCP: none confirmed. Access: free. Saudi/GCC: partial.
Cross-country benchmarks; Saudi Arabia appears in some datasets as a partner economy.
Source: https://www.oecd.org/en/data/insights/data-explainers/2024/09/api.html

**78. UN Comtrade.** API: yes, limited free preview. MCP: none confirmed. Access:
freemium. Saudi/GCC: strong.
Import and export flows by product and country. It tells a hardware or telecom vendor
which Saudi import categories grow fastest, which points to distributors worth
partnering with.
Source: https://comtrade.un.org/en/api-docs

### Layer 12. Relationships and ownership (2)

**79. GLEIF** (Legal Entity Identifier). API: yes. MCP: official, no login. Access: free.
Saudi/GCC: partial.
Every bank and many large companies hold an LEI, a global ID that also records the
company's direct and ultimate parent. It is free, official and machine-readable, so it is
the cheapest way to draw `OWNS` edges for banks and listed companies.
Source: https://www.gleif.org/en/lei-data/gleif-api/

**80. OpenOwnership.** API: limited. MCP: none confirmed. Access: free. Saudi/GCC: partial.
Beneficial-ownership data in a standard format for countries that publish it. Gulf
registries publish little here today; watch it rather than build on it.
Source: https://www.openownership.org/en/publications/usable-beneficial-ownership-data/features-of-better-beneficial-ownership-data/

### Layer 13. Partner programs and marketplaces (5)

**81. AWS Partner Central (ACE).** API: yes, Selling API for registered partners. MCP:
official, with approval required before writes. Access: partner-only. Saudi/GCC: strong.
AWS opened a Saudi region and runs the largest partner co-sell program in the market.
Partner Central's API lets a partner create, update and track co-sell opportunities,
accept AWS referrals, and receive events when an opportunity changes. Its MCP adds AI
help: pipeline insights, opportunity creation from meeting notes, and funding program
recommendations. For every client that is an AWS partner, Reven could mirror ACE
opportunities into Initiatives and push verified outcomes back. This is a strong
differentiator.
Source: https://docs.aws.amazon.com/partner-central/latest/developer-guide/partner-central-mcp-server.html

**82. Microsoft Partner Center.** API: yes, for partners. MCP: none confirmed. Access:
partner-only. Saudi/GCC: strong.
Customers, subscriptions, billing and referrals for Microsoft cloud resellers (CSP).
Microsoft runs Saudi datacenter regions and a large Saudi partner base. The referrals API
is the co-sell piece Reven would read.
Source: https://learn.microsoft.com/en-us/partner-center/developer/partner-center-rest-api-reference

**83. Google Cloud Channel API.** API: yes, for enrolled resellers. MCP: none confirmed.
Access: partner-only. Saudi/GCC: strong.
Customer, entitlement and offer management for Google Cloud resellers. Google runs a
Dammam cloud region. Same role as Partner Center.
Source: https://docs.cloud.google.com/channel/docs/reference/rpc

**84. PartnerStack.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
A partner program platform for software vendors: recruitment, referral links, deal
registration and payouts. A client that runs its program on PartnerStack can feed Reven
its partner list and deal registrations. Reven never handles the payouts (a hard non-goal).
Source: https://docs.partnerstack.com/docs/partnerstack-api

**85. Impartner.** API: yes. MCP: official, read-only. Access: paid. Saudi/GCC: partial.
An enterprise PRM with partner accounts, deal registrations, MDF (marketing funds) and
tiers. Same sync role as PartnerStack for larger vendors.
Source: https://impartner.com/lp/mcp/

### Layer 14. Account mapping and overlap (2)

**86. Crossbeam** (merged with Reveal in 2024). API: yes, top plan. MCP: official,
read-only. Access: paid. Saudi/GCC: partial (depends on whether the client's partners use
Crossbeam).
Crossbeam compares two companies' CRM lists without exposing them, and shows overlaps:
shared customers, your prospects who are their customers, and the contacts each side
knows. Its MCP tools include "partners overlapping on one account", "companies your
partners sell to that you have no deal on yet", and "partner-shared contacts". Reven has
two options. It can connect to Crossbeam for clients whose partners already use it.
Or it can build the same matching inside Reven on top of Share Grant, which the
ecosystem graph plan already calls for. Most Saudi partners do not use Crossbeam today,
so Reven's own matching may reach more of them.
Source: https://developers.mcp.crossbeam.com/

**87. Pocus.** API: not confirmed. MCP: none confirmed. Access: paid. Saudi/GCC:
unverified.
A product-led sales tool that scores accounts from CRM and product data. Not an
integration target; read it as a reference design.
Source: https://docs.pocus.com/docs/salesforce

### Layer 15. People and contacts (13)

**88. Apollo.** API: yes. MCP: official (`mcp.apollo.io`). Access: freemium; enrichment
uses credits. Saudi/GCC: partial.
Apollo searches and enriches companies and people, finds emails and runs sequences. It is
already your chosen source. Two rules from Apollo's own documentation: free accounts on a
personal email cannot use enrichment, and Apollo forbids using its MCP data to train AI
models. Check the redistribution clause before the Phase 2 catalog shows Apollo data to
all clients.
Source: https://docs.apollo.io/docs/apollo-mcp

**89. ZoomInfo.** API: yes, Enterprise. MCP: official (`mcp.zoominfo.com`; the agent
marked this unknown). Access: paid. Saudi/GCC: partial.
The largest commercial B2B contact and company database, with org charts, technologies,
intent and news ("Scoops"). Stronger than Apollo in North America; test Saudi coverage
side by side before paying.
Source: https://docs.zoominfo.com/docs/connect-to-zoominfo-mcp

**90. HubSpot Breeze Intelligence** (formerly Clearbit). API: no standalone API for new
customers. MCP: none for enrichment. Access: inside HubSpot only. Saudi/GCC: partial.
Enrichment for records already in HubSpot. Only relevant for clients on HubSpot.
Source: https://knowledge.hubspot.com/records/get-started-with-data-enrichment

**91. People Data Labs.** API: yes. MCP: none confirmed. Access: freemium. Saudi/GCC:
partial.
Raw person and company datasets with an enrichment API, priced for builders. Good for
matching messy CRM records to real companies at low cost.
Source: https://docs.peopledatalabs.com/docs/introduction

**92. Cognism.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Contact data with strong EMEA coverage and compliance checks, including phone numbers
checked against do-not-call lists. Worth a Saudi coverage test against Apollo.
Source: https://docs.cognism.com/docs/mcp-server

**93. Lusha.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Contact and company enrichment with buying-group and signal features.
Source: https://docs.lusha.com/mcp/overview

**94. LinkedIn APIs.** API: limited, partner approval per product. MCP: none confirmed.
Access: partner-only. Saudi/GCC: partial.
LinkedIn has the best professional data in the Gulf and the tightest access. Its APIs
serve sign-in, company pages, ads, Sales Navigator integrations and recruiting partners.
None of them lets Reven search or store LinkedIn profiles. A realistic use: "Sign in with
LinkedIn" so a user's own title and company fill in automatically.
Source: https://learn.microsoft.com/en-us/linkedin/

**95. Hunter.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Finds work emails from a name and domain and verifies them. Cheap and simple; pair it with
Apollo to fill gaps.
Source: https://hunter.io/api-documentation/v2

**96. NeverBounce.** API: yes. MCP: none confirmed. Access: paid. Saudi/GCC: partial.
Email verification only. Run every outreach list through a verifier before sending; a
high bounce rate damages the sender's domain for months.
Source: https://developers.neverbounce.com/reference/getting-started

**97. LeadIQ.** API: yes, GraphQL. MCP: official. Access: freemium. Saudi/GCC: partial.
Prospecting and enrichment with Salesforce export.
Source: https://developer.leadiq.com/

**98. RocketReach.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Professional and company lookup with emails and phones.
Source: https://docs.rocketreach.co/reference/rocketreach-api

**99. Dropcontact.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Cleans and enriches existing CRM contacts and validates emails. Built under GDPR rules,
which aligns well with PDPL's principles.
Source: https://developer.dropcontact.com/en/mcp/

**100. FullContact.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Identity resolution: it decides whether two contact records are the same person. Useful
once Reven merges contacts from several clients' CRMs within one tenant.
Source: https://docs.fullcontact.com/docs/mcp-server-overview

Snov.io (number 105) also finds and verifies contacts; it sits under outreach because its
main job is sending.

### Layer 16. CRM and PRM system of record (4)

**101. Salesforce.** API: yes. MCP: official, hosted, read-only or read-write servers.
Access: paid; MCP needs Enterprise Edition and Flex Credits. Saudi/GCC: strong.
The most common CRM among large Saudi vendors, banks and telecoms. Reven's v3 connector
should read accounts and opportunities and write back intros and verified outcomes.
Source: https://developer.salesforce.com/docs/platform/hosted-mcp-servers/guide/hosted-mcp-servers-overview.html

**102. HubSpot CRM.** API: yes. MCP: official (generally available since April 2026).
Access: freemium. Saudi/GCC: strong.
Common among Saudi startups and mid-size vendors. Its MCP reads and writes contacts,
companies, deals and engagements.
Source: https://developers.hubspot.com/ai-tools/mcp

**103. Microsoft Dynamics 365 / Dataverse.** API: yes. MCP: official, environment-enabled.
Access: paid. Saudi/GCC: strong.
Common in Saudi government entities and large Microsoft-centred enterprises. Same sync
role as Salesforce.
Source: https://learn.microsoft.com/en-us/power-apps/maker/data-platform/data-platform-mcp

**104. Pipedrive.** API: yes. MCP: none confirmed. Access: freemium. Saudi/GCC: strong.
A simple pipeline CRM popular with small Saudi vendors and agencies. Same sync role as
HubSpot.
Source: https://developers.pipedrive.com/docs/api/v1

### Layer 17. Communication and outreach (12)

**105. Snov.io.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Email finding, verification and multi-step email and LinkedIn campaigns. A low-cost
outreach engine for smaller clients.
Source: https://snov.io/api

**106. Outreach.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Enterprise sales sequences and activity tracking. Reven would read activity to log
partner intros as `Action` records.
Source: https://developers.outreach.io/mcp-server

**107. Salesloft.** API: yes. MCP: none confirmed. Access: paid. Saudi/GCC: partial.
Same role as Outreach for companies that use Salesloft.
Source: https://developers.salesloft.com/docs/api/

**108. Gmail API.** API: yes. MCP: official. Access: free with Google Workspace.
Saudi/GCC: strong.
Lets Reven read a user's partner email threads (with their consent) and attach intro
emails as Evidence, which the ecosystem graph plan calls "intro proof as Evidence".
Source: https://developers.google.com/workspace/gmail/api/reference/rest

**109. Microsoft Graph.** API: yes. MCP: official, but limited to IT administration; it
does not cover mail, files or Teams. Access: free with Microsoft 365. Saudi/GCC: strong.
The same role as Gmail for Outlook users, through Graph's mail and calendar APIs. Most
Saudi enterprises and government entities run Microsoft 365, so this matters more than
Gmail for your clients.
Source: https://learn.microsoft.com/en-us/graph/use-the-api

**110. Slack.** API: yes. MCP: official. Access: freemium. Saudi/GCC: strong.
Shared partner channels (Slack Connect) hold day-to-day partnership work. Reven can post
review reminders and decision requests there.
Source: https://docs.slack.dev/ai/slack-mcp-server/

**111. Twilio.** API: yes. MCP: official, documentation only. Access: freemium. Saudi/GCC:
partial.
SMS, voice and WhatsApp delivery. Saudi SMS needs a registered sender ID through CST
rules; check before use.
Source: https://www.twilio.com/docs/usage/api

**112. WhatsApp Business Platform** (Meta). API: yes, Cloud API. MCP: official beta.
Access: paid per conversation. Saudi/GCC: strong.
WhatsApp is the main business messaging channel in Saudi Arabia. The Cloud API sends
approved template messages and receives replies, but only to people who opted in. Use it
for review reminders and intro confirmations to partners who agreed to receive them, never
for cold outreach.
Source: https://developers.facebook.com/documentation/business-messaging/whatsapp/overview

**113. Intercom.** API: yes. MCP: official (US and EU workspaces). Access: paid.
Saudi/GCC: partial.
Customer messaging and support. Useful if a client supports its partners through
Intercom.
Source: https://developers.intercom.com/docs/references/rest-api/api.intercom.io

**114. Zendesk.** API: yes. MCP: none confirmed as a server. Access: paid. Saudi/GCC:
unverified.
Support tickets. Partner escalations logged here can feed `Partnership.health`.
Source: https://developer.zendesk.com/api-reference/

**115. Freshdesk.** API: yes. MCP: vendor describes an integration; confirm. Access: paid.
Saudi/GCC: unverified.
Same role as Zendesk.
Source: https://developers.freshdesk.com/api/

**116. Front.** API: yes. MCP: official. Access: paid. Saudi/GCC: unverified.
Shared team inboxes, often used for partner@ mailboxes.
Source: https://dev.frontapp.com/docs/mcp-server

### Layer 18. Meetings, calendar and conversation intelligence (5)

**117. Zoom.** API: yes. MCP: official, with a documented Saudi Arabia regional gateway.
Access: freemium. Saudi/GCC: strong.
Meetings, recordings and transcripts. Reven can turn a partner review meeting's transcript
into Review notes, Decisions and Actions for a person to confirm.
Source: https://developers.zoom.us/docs/mcp/zoom/

**118. Calendly.** API: yes. MCP: official. Access: freemium. Saudi/GCC: strong.
Booking links. When a partner books an intro through a Calendly link, Reven can mark the
"intro requested" Action as done.
Source: https://developer.calendly.com/docs/mcp/calendly-mcp-server

**119. Google Calendar.** API: yes. MCP: official. Access: free with Workspace. Saudi/GCC:
strong.
Lets Reven put partnership reviews (`Partnership.nextReviewAt`) on attendees' calendars.
Microsoft 365 users get the same through Microsoft Graph's calendar API.
Source: https://developers.google.com/workspace/calendar/api

**120. Gong.** API: yes. MCP: official, read-only. Access: paid. Saudi/GCC: partial.
Records and analyses sales calls. Its MCP answers "what did the partner commit to on the
last three calls?". Relevant for clients that already pay for Gong.
Source: https://help.gong.io/apidocs/

**121. Fireflies.ai.** API: yes, GraphQL. MCP: official. Access: freemium. Saudi/GCC:
partial.
A cheaper meeting recorder with transcripts, summaries and action items. Check Arabic
transcription quality before you promise it to Saudi clients.
Source: https://docs.fireflies.ai/getting-started/mcp-configuration

### Layer 19. Documents and contracts (8)

**122. DocuSign.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
E-signature and agreement management. When a partner agreement is signed, DocuSign's
webhook can move Reven's `AgreementVersion` to approved and attach the signed file as
Evidence.
Source: https://developers.docusign.com/platform/mcp-server/

**123. Google Drive.** API: yes. MCP: official. Access: free with Workspace. Saudi/GCC:
strong.
Lets users attach Drive files as Evidence without copying them into Reven, which also
avoids the container-disk problem noted in the roadmap.
Source: https://developers.google.com/workspace/drive/api/guides/configure-mcp-server

**124. Notion.** API: yes. MCP: official. Access: freemium. Saudi/GCC: strong.
Partner playbooks and account plans. Reven could publish a partner review pack to Notion.
Source: https://developers.notion.com/guides/mcp/get-started-with-mcp

**125. Microsoft SharePoint.** API: yes, through Microsoft Graph. MCP: none confirmed.
Access: paid. Saudi/GCC: strong in practice.
Where most Saudi enterprises and government entities keep contracts. Same role as Drive
for Microsoft clients.
Source: https://learn.microsoft.com/en-us/sharepoint/dev/sp-add-ins/get-to-know-the-sharepoint-rest-service

**126. Dropbox.** API: yes. MCP: official (`mcp.dropbox.com`). Access: freemium.
Saudi/GCC: partial.
File storage and Dropbox Sign.
Source: https://help.dropbox.com/integrations/connect-dropbox-mcp-server

**127. Box.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Enterprise content with retention and governance. Used by regulated clients such as
banks.
Source: https://developer.box.com/reference

**128. Adobe Acrobat Sign.** API: yes. MCP: none confirmed. Access: paid. Saudi/GCC:
partial.
E-signature, common in government and enterprise. Same role as DocuSign.
Source: https://developer.adobe.com/acrobat-sign/docs/overview/developer_guide/

**129. PandaDoc.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Proposals and quotes with signature. Useful for joint proposals two partners send a
customer.
Source: https://developers.pandadoc.com/docs/how-to-use-the-pandadoc-mcp-server

### Layer 20. Forms, surveys and partner intake (3)

**130. Jotform.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Partner application and onboarding forms with Arabic support.
Source: https://api.jotform.com/docs/

**131. Typeform.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Partner satisfaction and qualification surveys.
Source: https://www.typeform.com/developers/get-started/

**132. SurveyMonkey.** API: yes, limited. MCP: none confirmed. Access: paid. Saudi/GCC:
partial.
Same role as Typeform.
Source: https://api.surveymonkey.com/v3/docs/

### Layer 21. Consent, identity and compliance (7)

**133. SDAIA PDPL services.** API: not confirmed. MCP: none confirmed. Access:
government. Saudi/GCC: strong.
SDAIA is the PDPL regulator. It publishes the law, the implementing regulations, the
transfer regulation and a data marketplace. It offers no consent API. Reven needs its
documents, not an integration: the transfer regulation's Article 7 risk assessment is the
template for Phase 4's legal review.
Source: https://sdaia.gov.sa/Documents/RegulationonPersonalDataEN.pdf

**134. Nafath** (national single sign-on). API: limited, through licensed providers.
MCP: none confirmed. Access: government and partner. Saudi/GCC: strong.
Verifies a Saudi resident's identity through the Nafath app. Etimad and other government
portals already use it. Reven could use it to verify that a user is who they say they
are before sharing sensitive partner data; access goes through an approved provider.
Source: https://developer.smsc.sa/api/68/nafath-national-single-sign-services

**135. ZATCA e-invoicing (Fatoora).** API: limited, for invoicing systems. MCP: none
confirmed. Access: government. Saudi/GCC: strong.
Saudi e-invoicing clearance. Reven's product rules forbid invoicing, so Reven never
integrates here. Listed so that nobody adds it by mistake.
Source: https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/

**136. OpenSanctions.** API: yes, metered. MCP: available through its yente client.
Access: freemium. Saudi/GCC: partial.
Sanctions lists and politically exposed persons from hundreds of sources. Banks among your
clients will expect a partner to pass screening before onboarding. Reven can run the check
and attach the result as Evidence.
Source: https://www.opensanctions.org/docs/api/

**137. OneTrust.** API: yes. MCP: documentation only. Access: paid. Saudi/GCC: strong.
Enterprise consent and privacy management. Large Saudi clients often run OneTrust already;
Reven should read consent status from it, not duplicate it.
Source: https://developer.onetrust.com/onetrust/reference/quick-start-guide

**138. Didomi.** API: yes. MCP: none confirmed. Access: paid. Saudi/GCC: partial.
Consent and preference management, a lighter alternative to OneTrust.
Source: https://developers.didomi.io/api-and-platform/introduction

**139. Cookiebot.** API: limited. MCP: none confirmed. Access: freemium. Saudi/GCC:
partial.
Website cookie consent. It covers Reven's own marketing site, not partner data.
Source: https://support.cookiebot.com/hc/en-us/sections/360001333773-Cookiebot-API

### Layer 22. AI research and reading (4)

**140. Exa.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
A search engine built for AI, with an agent that runs multi-step research and returns
structured tables with citations (the engine behind this document). Reven can use it in
Phase 2 to build catalog lists such as "Saudi systems integrators certified on SAP",
with every row cited.
Source: https://exa.ai/docs/get-started/exa-mcp

**141. Tavily.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Search, extraction and crawling for AI agents. An alternative to Exa; test both on 20
Saudi queries and keep the one with better Arabic results.
Source: https://docs.tavily.com/documentation/api-reference/endpoint/search

**142. Perplexity.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial.
Cited research answers and web search. Good for one-page company briefs.
Source: https://docs.perplexity.ai/docs/getting-started/integrations/mcp-server

**143. Jina AI Reader.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Converts any URL or PDF into clean text for an AI model. A cheap pre-processing step for
the research engine.
Source: https://docs.jina.ai/

### Layer 23. Integration and warehouse (7)

**144. Clay.** API: limited. MCP: official. Access: paid. Saudi/GCC: partial.
Clay chains dozens of enrichment providers in one table: try Apollo, then Hunter, then
People Data Labs, until one returns an email. Reven's Phase 4 could copy this pattern
("waterfall enrichment") with its own provider order.
Source: https://university.clay.com/docs/connect-to-clay-mcp

**145. Zapier.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Connects Reven to thousands of apps without custom code. A Reven Zapier app ("when an
Outcome is verified, do X") gives clients integrations Reven never builds itself.
Source: https://docs.zapier.com/mcp/home

**146. Make.** API: yes. MCP: official. Access: freemium. Saudi/GCC: partial.
Same role as Zapier, with visual scenarios. Popular in the Gulf agency market.
Source: https://developers.make.com/mcp-server

**147. n8n.** API: yes. MCP: official. Access: freemium; can run on your own servers.
Saudi/GCC: strong.
An automation tool a client can host inside Saudi Arabia. That matters for government and
bank clients that refuse to send data abroad.
Source: https://docs.n8n.io/connect/connect-to-n8n-mcp-server

**148. Segment.** API: yes. MCP: none confirmed. Access: paid. Saudi/GCC: partial.
Collects and routes product and customer events. Relevant for clients that want Reven
events in their analytics stack.
Source: https://www.twilio.com/docs/segment/api/public-api

**149. Snowflake.** API: yes. MCP: official, managed. Access: paid. Saudi/GCC: partial.
Large clients keep revenue data here. A Reven-to-Snowflake export of verified outcomes and
partner attribution is a common enterprise request.
Source: https://docs.snowflake.com/en/developer-guide/snowflake-rest-api/reference

**150. Google BigQuery.** API: yes. MCP: official. Access: paid. Saudi/GCC: partial; the
Dammam region keeps data in the Kingdom.
Same role as Snowflake for Google Cloud clients.
Source: https://docs.cloud.google.com/bigquery/docs/reference/mcp

---

## Part 4. What to connect first, by roadmap phase

The list holds 150 sources; Reven needs about 15 of them in the next year. The order below
follows the roadmap in the design spec and favours sources with strong Saudi coverage.

**Phase 1, know the client (now).** Apollo (already chosen) and Claude's web fetch (already
planned). Add **Wathq**: one SAR 12 lookup per client turns "a website and a name" into a
verified Saudi legal entity with its owners and licensed activities. That single fact makes
every later layer trustworthy.

**Phase 2, the Reven catalog.** Build the catalog from sources with strong Saudi coverage
and clear display rights:

- **Wathq**: legal identity for every Saudi entry.
- **MAGNiTT**: Saudi startups.
- **Q4 or SAHMK**: listed companies.
- **Google Maps Places**: local SMEs by category and city.
- **GLEIF**: free parent links for banks and listed companies.
- **Wappalyzer or TheirStack**: technology tags.
- **Exa**: cited list-building for niche segments.

Apollo fills headcount and industry gaps only after the contract check.

**Phase 3, search and reach.** Connect the client's own systems before buying more data:

- CRM sync: **Salesforce**, **HubSpot** or **Dynamics**.
- Mail and calendar: **Microsoft Graph** and **Gmail**.
- Partner messaging: **WhatsApp Business**, opted-in contacts only.
- Government deals: **Etimad** Contracts Plus.
- Account mapping: **Crossbeam** for clients whose partners use it, and Reven's own
  Share Grant matching for everyone else.

**Phase 4, people.** Apollo people search, then **Hunter** to fill email gaps and
**NeverBounce** to verify before sending, with **OneTrust** or Reven's own consent ledger.
Start the SDAIA Article 7 risk assessment before the first person record leaves Saudi
Arabia.

**Phase 5, keep fresh and co-sell.** Add signals and hyperscaler co-sell:

- Signals: **PredictLeads** (hiring, technology and company-to-company connections), and
  **GDELT** or **NewsAPI** for news.
- Hyperscaler co-sell: **AWS Partner Central**, **Microsoft Partner Center** and **Google
  Cloud Channel**. These turn Reven from a tracker into the place where co-sell deals live.

**Skip or defer:** Google Custom Search (closing), Bing Search (retired), Ticketmaster,
Stack Exchange, npm, Cookiebot (no partnership value); ZATCA (Reven never invoices);
PitchBook and HG Insights (cost exceeds value until clients demand them); Bombora and
TechTarget (no proven Saudi coverage).
