export const reportReasons = {
  unexpected_access: "Unexpected access to data or credentials",
  malicious_behavior: "Suspected malicious behavior",
  misleading_info: "Misleading description or instructions",
  impersonation: "Impersonation or false attribution",
} as const;

export type ReportReason = keyof typeof reportReasons;
export type SkillPreference = { bookmarked: boolean; reason: ReportReason | null };
export type SkillPreferences = Record<string, SkillPreference>;
export type SkillUpdate = { action: "bookmark"; value: boolean } | { action: "report"; value: ReportReason | null };
