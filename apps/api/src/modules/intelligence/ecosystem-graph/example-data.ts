/**
 * Example companies for the pilot workspace and local development.
 *
 * Names, cities and sizes come from the account-level results in
 * `ACCOUNT_GRAPH.md`. The tools, focus areas, sector codes and lists are
 * illustrative: that source never published them. They are examples of what
 * someone would type in, not claims about these companies, and the product
 * marks the records as example data (`source = SEED`).
 *
 * No connection is written down here. The map works them out with the same
 * formula it uses for everybody, so each percentage can be explained by its
 * parts and refreshing the map changes nothing.
 */
export interface ExampleAccount {
  name: string;
  headcount: number;
  hqCity: string;
  hqCountry: string;
  parentName?: string;
  technologies: string[];
  keywords: string[];
  /** NAICS. */
  industryCodes: string[];
  lists: string[];
}

export const EXAMPLE_ACCOUNTS: readonly ExampleAccount[] = [
  {
    name: 'HungerStation',
    headcount: 4700,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    parentName: 'Delivery Hero',
    technologies: ['Braze', 'Dart', 'DocuSign', 'Flutter', 'Google Maps', 'Kotlin', 'Twilio'],
    keywords: ['customer care', 'delivery', 'logistics', 'online ordering', 'restaurants'],
    industryCodes: ['492210', '722513'],
    lists: ['Delivery launch partners'],
  },
  {
    name: 'geidea',
    headcount: 1800,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    parentName: 'Gulf Capital',
    technologies: [
      'Apple Pay',
      'Databricks',
      'Fortinet',
      'Kotlin',
      'Microsoft SQL Server',
      'Veeam',
    ],
    keywords: ['banking', 'fintech', 'merchants', 'payments', 'POS', 'SME'],
    industryCodes: ['522320', '513210'],
    lists: ['Payments shortlist'],
  },
  {
    name: 'Tamara',
    headcount: 1500,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    technologies: ['Apple Pay', 'Braze', 'Flutter', 'Google Play', 'New Relic', 'Taleo'],
    keywords: ['consumer finance', 'fintech', 'installments', 'merchants', 'payments'],
    industryCodes: ['522320', '522291'],
    lists: ['Payments shortlist'],
  },
  {
    name: 'Halan',
    headcount: 1100,
    hqCity: '6th of October City',
    hqCountry: 'Egypt',
    technologies: ['Cloudflare', 'Flutter', 'Google Play', 'Mixpanel', 'OpenAI', 'Taleo'],
    keywords: ['banking', 'consumer finance', 'fintech', 'installments', 'payments'],
    industryCodes: ['522320', '522291'],
    lists: [],
  },
  {
    name: 'neoleap',
    headcount: 620,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    technologies: [
      'Apple Pay',
      'Flutter',
      'Microsoft Dynamics 365',
      'Microsoft SQL Server',
      'Red Hat OpenShift',
      'Veeam',
    ],
    keywords: ['banking', 'fintech', 'merchants', 'payments', 'POS'],
    industryCodes: ['522320'],
    lists: ['Payments shortlist'],
  },
  {
    name: 'Floward',
    headcount: 1100,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    technologies: ['Braze', 'DocuSign', 'Google Maps', 'Playwright', 'Twilio', 'Zapier'],
    keywords: ['campaigns', 'delivery', 'gifts', 'logistics', 'online ordering'],
    industryCodes: ['492210', '459310'],
    lists: ['Delivery launch partners'],
  },
  {
    name: 'Salla',
    headcount: 980,
    hqCity: 'Mecca',
    hqCountry: 'Saudi Arabia',
    technologies: ['Amazon OpenSearch', 'Apple Pay', 'HubSpot', 'Laravel', 'Snowflake', 'Twilio'],
    keywords: ['e-commerce', 'marketing', 'merchants', 'payments', 'SaaS', 'SME'],
    industryCodes: ['513210', '518210'],
    lists: ['Commerce platforms'],
  },
  {
    name: 'Foodics',
    headcount: 700,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    parentName: 'ALWANS',
    technologies: ['Apple Pay', 'HubSpot', 'Laravel', 'Mailchimp', 'OpenAI', 'Snowflake'],
    keywords: ['merchants', 'payments', 'POS', 'restaurants', 'SaaS', 'SME'],
    industryCodes: ['513210', '522320'],
    lists: ['Commerce platforms'],
  },
  {
    name: 'Unifonic',
    headcount: 550,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    technologies: [
      'Amazon OpenSearch',
      'HubSpot',
      'Keycloak',
      'Kibana',
      'Mailchimp',
      'Twilio',
      'Zapier',
    ],
    keywords: ['AI', 'automation', 'campaigns', 'customer care', 'marketing', 'SaaS'],
    industryCodes: ['513210', '517810'],
    lists: ['Commerce platforms'],
  },
  {
    name: 'MOZN',
    headcount: 400,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    technologies: ['Databricks', 'Google Vertex AI', 'Keycloak', 'MLflow', 'OpenAI', 'Snowflake'],
    keywords: ['AI', 'automation', 'enterprise software', 'fraud prevention', 'SaaS'],
    industryCodes: ['513210', '541511'],
    lists: [],
  },
  {
    name: 'Takamol Holding',
    headcount: 1600,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    technologies: ['Fortinet', 'GraphQL', 'Keycloak', 'Kibana', 'Microsoft Intune', 'ServiceNow'],
    keywords: ['consulting', 'digital services', 'government', 'SME', 'talent', 'training'],
    industryCodes: ['541611', '611430'],
    lists: ['National programs'],
  },
  {
    name: 'Elm Company',
    headcount: 1500,
    hqCity: 'Riyadh',
    hqCountry: 'Saudi Arabia',
    parentName: 'Public Investment Fund (PIF)',
    technologies: [
      'Cisco Webex',
      'GraphQL',
      'Microsoft Intune',
      'Microsoft Power BI',
      'Red Hat OpenShift',
      'ServiceNow',
    ],
    keywords: ['consulting', 'cybersecurity', 'digital services', 'government', 'training'],
    industryCodes: ['541512', '541611'],
    lists: ['National programs'],
  },
  {
    name: 'aramco digital',
    headcount: 340,
    hqCity: 'Dhahran',
    hqCountry: 'Saudi Arabia',
    parentName: 'aramco',
    technologies: [
      'Cisco Webex',
      'Google Vertex AI',
      'Microsoft Dynamics 365',
      'Microsoft Power BI',
      'Red Hat OpenShift',
      'ServiceNow',
    ],
    keywords: ['AI', 'cloud', 'cybersecurity', 'digital services', 'talent'],
    industryCodes: ['541512', '517810'],
    lists: ['National programs'],
  },
];
