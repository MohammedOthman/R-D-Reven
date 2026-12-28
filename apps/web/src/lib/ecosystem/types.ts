export type FeatureFamily = 'technologies' | 'keywords' | 'industries' | 'lists';

export interface GraphEdgeComponent {
  family: FeatureFamily;
  score: number;
  evidence: string[];
}

export interface GraphEdge {
  source: string;
  target: string;
  score: number;
  components: GraphEdgeComponent[];
}

/** The size of the map. Positions run from 0 to these. */
export interface MapWorld {
  width: number;
  height: number;
}

export interface GraphNode {
  id: string;
  name: string;
  group: number;
  headcount: number | null;
  hqCity: string | null;
  hqCountry: string | null;
  centrality: number;
  /** Drawn size in map units. The API lays the map out around it. */
  radius: number;
  x: number;
  y: number;
}

export interface GraphGroup {
  id: number;
  /** Null when its companies share nothing to name it by. See `groupName`. */
  label: string | null;
  members: number;
  topTerms: string[];
}

export interface EcosystemGraph {
  world: MapWorld;
  nodes: GraphNode[];
  edges: GraphEdge[];
  groups: GraphGroup[];
  provenance: {
    calculationVersion: string;
    refreshedAt: string;
    weights: Record<string, number>;
    source: 'stored' | 'computed';
  };
}

export interface EcosystemNeighbour {
  id: string;
  name: string;
  headcount: number | null;
  score: number;
  components: GraphEdgeComponent[];
}

export interface EcosystemPartner {
  partnerId: string;
  name: string;
  relationship: string | null;
  stage: string | null;
  health: string | null;
}

export interface EcosystemAccount {
  id: string;
  name: string;
  domains: string[];
  headcount: number | null;
  hqCity: string | null;
  hqCountry: string | null;
  parentName: string | null;
  revenue: string | null;
  technologies: string[];
  keywords: string[];
  industryCodes: string[];
  lists: string[];
  /** SEED marks example data. */
  source: string;
  status: 'ACTIVE' | 'ARCHIVED';
  version: number;
  updatedAt: string;
}

export type ArchivedAccount = Pick<
  EcosystemAccount,
  'id' | 'name' | 'domains' | 'version' | 'updatedAt'
>;

export interface EcosystemAccountDetail {
  account: EcosystemAccount;
  group: GraphGroup | null;
  centrality: number;
  neighbours: EcosystemNeighbour[];
  partners: EcosystemPartner[];
  missing: {
    technologies: boolean;
    keywords: boolean;
    industries: boolean;
  };
}
