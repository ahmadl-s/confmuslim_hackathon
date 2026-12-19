import { PARSE_FAILURE_LABEL } from "@/lib/board";
import type { Card, ConfidenceMap } from "@/lib/schema";

// Fake Malaysian flood reports for building the board before the API exists
// (task 3.4, used by 3.9). Place names are made up or generic and no message
// contains personal data. Covers all four Types, all three Urgencies, one
// unverified location, one claimed card and one Parse_Failure_Card.

const MINUTE = 60_000;

const CONFIDENT: ConfidenceMap = {
  type: "confident",
  urgency: "confident",
  location: "confident",
  peopleCount: "confident",
  neededAction: "confident",
};

const ALL_UNVERIFIED: ConfidenceMap = {
  type: "unverified",
  urgency: "unverified",
  location: "unverified",
  peopleCount: "unverified",
  neededAction: "unverified",
};

type MockSeed = Omit<Card, "createdAt" | "claimedAt"> & {
  minutesAgo: number;
  claimedMinutesAgo?: number;
};

const SEEDS: MockSeed[] = [
  {
    id: "mock-1",
    minutesAgo: 3,
    type: "Rescue",
    urgency: "Critical",
    location: "Jalan 25/3, Taman Sri Muda",
    peopleCount: 5,
    neededAction: "Send a boat for a family of 5 stuck on their roof",
    confidence: CONFIDENT,
    originalText: "Tolong!! Family of 5 stuck atas bumbung, Jalan 25/3 Taman Sri Muda. Air naik cepat, ada budak kecil.",
    status: "open",
    claimedBy: null,
    isParseFailure: false,
  },
  {
    id: "mock-2",
    minutesAgo: 7,
    type: "Medical",
    urgency: "Critical",
    location: "Kampung Baru Hulu",
    peopleCount: 1,
    neededAction: "Bring insulin and a medic for an elderly man with diabetes",
    confidence: CONFIDENT,
    originalText: "Pakcik kat Kampung Baru Hulu dah 2 hari tak dapat insulin, dia diabetes, makin lemah. Perlu medic segera.",
    status: "open",
    claimedBy: null,
    isParseFailure: false,
  },
  {
    id: "mock-3",
    minutesAgo: 15,
    claimedMinutesAgo: 4,
    type: "Rescue",
    urgency: "High",
    location: "Blok C, Pangsapuri Seri Bayu",
    peopleCount: 12,
    neededAction: "Move 12 residents from the flooded ground floor to higher ground",
    confidence: CONFIDENT,
    originalText: "Blok C Pangsapuri Seri Bayu ground floor dah banjir paras pinggang. 12 orang nak keluar, lif rosak.",
    status: "claimed",
    claimedBy: "Team Boat 2",
    isParseFailure: false,
  },
  {
    id: "mock-4",
    minutesAgo: 22,
    type: "Shelter",
    urgency: "High",
    location: "Dewan Orang Ramai, Kampung Parit Tengah",
    peopleCount: 30,
    neededAction: "Find a dry place to sleep tonight for about 30 evacuees",
    confidence: { ...CONFIDENT, peopleCount: "unverified" },
    originalText: "Lebih kurang 30 mangsa kat Dewan Orang Ramai Kampung Parit Tengah, dewan pun dah mula masuk air. Need new shelter tonight.",
    status: "open",
    claimedBy: null,
    isParseFailure: false,
  },
  {
    id: "mock-5",
    minutesAgo: 9,
    type: "Supply Offer",
    urgency: "Medium",
    location: "near the old petrol station",
    peopleCount: "unknown",
    neededAction: "Collect 200 bottles of water and 50 food packs offered for delivery",
    confidence: { ...CONFIDENT, location: "unverified", peopleCount: "unverified" },
    originalText: "Ada 200 botol air dan 50 food pack, boleh hantar guna lori. Kami dekat stesen minyak lama.",
    status: "open",
    claimedBy: null,
    isParseFailure: false,
  },
  {
    id: "mock-6",
    minutesAgo: 41,
    type: "Shelter",
    urgency: "Medium",
    location: "Sekolah Kebangsaan Taman Desa Bakti",
    peopleCount: 40,
    neededAction: "School hall can take 40 more people with mats and blankets",
    confidence: CONFIDENT,
    originalText: "SK Taman Desa Bakti hall boleh tampung 40 orang lagi. Tikar dan selimut ada.",
    status: "open",
    claimedBy: null,
    isParseFailure: false,
  },
  {
    id: "mock-7",
    minutesAgo: 2,
    type: null,
    urgency: null,
    location: "unknown",
    peopleCount: "unknown",
    neededAction: PARSE_FAILURE_LABEL,
    confidence: ALL_UNVERIFIED,
    originalText: "jln tepi sungai tu?? air dah sampai... 3 org ke 4 tak pasti @@ bot ada tak",
    status: "open",
    claimedBy: null,
    isParseFailure: true,
  },
];

/** Mock cards with createdAt and claimedAt set relative to `now`, so ages read naturally. */
export function mockCards(now: Date | number = Date.now()): Card[] {
  const nowMs = now instanceof Date ? now.getTime() : now;
  return SEEDS.map(({ minutesAgo, claimedMinutesAgo, ...card }) => ({
    ...card,
    createdAt: new Date(nowMs - minutesAgo * MINUTE).toISOString(),
    claimedAt: claimedMinutesAgo === undefined ? null : new Date(nowMs - claimedMinutesAgo * MINUTE).toISOString(),
  }));
}
