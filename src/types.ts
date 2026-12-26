export type Lang = "en" | "ms" | "zh";

export type Category = "world" | "tech" | "economy" | "safety";

export type Slot = "morning" | "evening" | "night";

export interface Story {
  rank: number;
  category: Category;
  url: string;
  source: string;
  published_at: string;
  /** Present only when AI curation fell back to raw RSS output. */
  needs_translation?: boolean;
  title: { en: string; ms: string; zh: string };
  summary: { en: string; ms: string; zh: string };
}

export interface Area {
  code: string;
  label: { en: string; ms: string; zh: string };
  lat: number;
  lng: number;
  top_10: Story[];
  /** MYT ISO time of the last successful live refresh for this region. */
  last_updated?: string | null;
  /** True when the most recent live fetch for this region failed. */
  fetch_failed?: boolean;
}

export interface LatestData {
  date: string;
  slot: Slot;
  updated_at_myt: string;
  areas: Record<string, Area>;
}

export type RegionCode = "MY" | "SG" | "JP" | "GB" | "US" | "AU";

export const REGION_CODES: RegionCode[] = ["MY", "SG", "JP", "GB", "US", "AU"];
