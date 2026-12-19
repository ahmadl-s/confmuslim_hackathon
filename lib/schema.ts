import { z } from "zod";

// Shared contract: the AI output shape, the API input checks and the TypeScript types.

export const Type = z.enum(["Rescue", "Supply Offer", "Shelter", "Medical"]);
export const Urgency = z.enum(["Critical", "High", "Medium"]);
export const Confidence = z.enum(["confident", "unverified"]);

export type IncidentType = z.infer<typeof Type>;
export type UrgencyLevel = z.infer<typeof Urgency>;
export type ConfidenceLevel = z.infer<typeof Confidence>;

export const ConfidenceSchema = z.object({
  type: Confidence,
  urgency: Confidence,
  location: Confidence,
  peopleCount: Confidence,
  neededAction: Confidence,
});

export const PeopleCountSchema = z.union([
  z.number().int().nonnegative(),
  z.literal("unknown"),
]);

export const ReportSchema = z.object({
  type: Type,
  urgency: Urgency,
  location: z.string().min(1), // text as written, or "unknown"
  peopleCount: PeopleCountSchema,
  neededAction: z.string().min(1).max(200), // short plain sentence
  confidence: ConfidenceSchema,
  originalText: z.string().min(1),
});

export const ExtractionSchema = z.object({
  reports: z.array(ReportSchema).min(1),
});

export type ConfidenceMap = z.infer<typeof ConfidenceSchema>;
export type PeopleCount = z.infer<typeof PeopleCountSchema>;
export type Report = z.infer<typeof ReportSchema>;
export type Extraction = z.infer<typeof ExtractionSchema>;

export const CardStatus = z.enum(["open", "claimed", "resolved"]);
export type CardStatusValue = z.infer<typeof CardStatus>;

// A Card is a stored Report. `type` and `urgency` are null only for a
// Parse_Failure_Card (isParseFailure = true).
export type Card = Omit<Report, "type" | "urgency"> & {
  id: string;
  createdAt: string;
  status: CardStatusValue;
  claimedBy: string | null;
  claimedAt: string | null;
  isParseFailure: boolean;
  type: IncidentType | null; // null only when isParseFailure
  urgency: UrgencyLevel | null; // null only when isParseFailure
};
