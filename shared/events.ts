export type EventKind = "hackathons" | "clubs";

export const EVENT_KINDS: { id: EventKind; label: string }[] = [
  { id: "hackathons", label: "Hackathons" },
  { id: "clubs", label: "Campus clubs" },
];

export type Region = { id: string; label: string; location?: string; phrase: string };

export const REGIONS: Region[] = [
  { id: "any", label: "Anywhere", phrase: "" },
  { id: "us", label: "United States", location: "US", phrase: "United States" },
  { id: "ca", label: "Canada", location: "CA", phrase: "Canada" },
  { id: "uk", label: "United Kingdom", location: "GB", phrase: "UK" },
  { id: "in", label: "India", location: "IN", phrase: "India" },
  { id: "sg", label: "Singapore", location: "SG", phrase: "Singapore" },
];

export function getRegion(id: string): Region | undefined {
  return REGIONS.find((r) => r.id === id);
}

/** Pages read per search. */
export const MAX_EVENT_PAGES = 10;
