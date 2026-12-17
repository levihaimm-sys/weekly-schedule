export const DAYS_HEBREW = [
  "יום ראשון",
  "יום שני",
  "יום שלישי",
  "יום רביעי",
  "יום חמישי",
  "יום שישי",
  "שבת",
] as const;

export const DAYS_SHORT = ["א'", "ב'", "ג'", "ד'", "ה'", "ו'", "ש'"] as const;

export const LESSON_STATUS = {
  scheduled: "מתוכנן",
  completed: "הושלם",
  cancelled: "בוטל",
  substitute: "מחליף",
} as const;

export type LessonStatus = keyof typeof LESSON_STATUS;

// change_notes written when the instructor reports a lesson didn't take place (status becomes
// "cancelled" too). Those stay in the instructor's reports; office cancellations don't.
export const INSTRUCTOR_NOT_HELD_NOTE = "לא התקיים - דווח ע״י המדריך/ה";
// PostgREST .or() filter: everything except lessons the office cancelled.
export const INSTRUCTOR_REPORT_FILTER = `status.neq.cancelled,change_notes.eq."${INSTRUCTOR_NOT_HELD_NOTE}"`;

export const ROLES = {
  admin: "מנהל",
  instructor: "מדריך",
} as const;

export type UserRole = keyof typeof ROLES;

export const INSTRUCTOR_REQUEST_TYPES = {
  absence: "חיסור",
  lateness: "איחור צפוי",
  other: "הודעה",
} as const;

export type InstructorRequestType = keyof typeof INSTRUCTOR_REQUEST_TYPES;

export const INSTRUCTOR_STATUS = {
  active: "פעיל",
  substitute: "משלים",
  inactive: "לא פעיל",
} as const;

export type InstructorStatusType = keyof typeof INSTRUCTOR_STATUS;

export const EMPLOYMENT_TYPE = {
  permanent: "קבוע",
  temporary: "זמני",
} as const;

export type EmploymentType = keyof typeof EMPLOYMENT_TYPE;

export const CLASSIFICATIONS = {
  regular: "קבוע",
  fill_in: "משלים",
  inactive: "לא פעיל",
} as const;

export type ClassificationType = keyof typeof CLASSIFICATIONS;

export const CLIENTS = ["טומשין", "טומשין כצנלסון", "עיריית הוד השרון", "אופק", "ינוקא"] as const;

export type Client = (typeof CLIENTS)[number];

export const CLIENT_CITIES: Record<string, string[]> = {
  "טומשין": ["פת", "גבעתיים", "ראש העין", "באר יעקב"],
  "טומשין כצנלסון": ["גבעתיים כצנלסון"],
  "עיריית הוד השרון": ["הוד השרון"],
  "אופק": ["נחל שורק"],
  "ינוקא": ["נס ציונה"],
};

export const RECRUITMENT_STATUS = {
  pending: "טרם נעשה פניה",
  called: "שיחת טלפון",
  no_answer: "לא ענה",
  interview: "תואם ראיון",
  not_suitable: "לא מתאים",
} as const;

export type RecruitmentStatus = keyof typeof RECRUITMENT_STATUS;

export const RECRUITMENT_SERIOUSNESS = {
  inactive: "לא פעיל",
  initial_screening: "סינון ראשוני",
  question_mark: "בסימן שאלה",
  hot_active: "מועמד חם ופעיל",
} as const;

export type RecruitmentSeriousness = keyof typeof RECRUITMENT_SERIOUSNESS;

export const CLIENT_STATUS = {
  existing_client: "לקוח קיים",
  potential_client: "לקוח פוטנציאלי",
  not_relevant: "לא רלוונטי",
} as const;

export type ClientStatus = keyof typeof CLIENT_STATUS;

export const CLIENT_PRIORITY = {
  high: "גבוהה",
  medium: "בינונית",
  low: "נמוכה",
} as const;

export type ClientPriority = keyof typeof CLIENT_PRIORITY;

export const TIME_PERIODS = {
  morning: "בוקר",
  afternoon: "צהרון",
} as const;

export type TimePeriod = keyof typeof TIME_PERIODS;

export const NEED_STATUS = {
  open: "פתוח",
  partially_filled: "שיבוץ זמני",
  safe_assignment: "שיבוץ בטוח",
  filled: "מלא",
} as const;

export type NeedStatus = keyof typeof NEED_STATUS;

/**
 * Categories whose optgroup header is suppressed in the lesson-plan dropdown (flattened
 * into the list). Order here also drives the dropdown's display order: "פתיחת שנה,
 * היכרות וכללי בסיס" (מערך 1-2) first, then the new equipment-station sets (מערך 3-40),
 * then everything else in its normal order.
 */
export const NO_HEADER_LESSON_PLAN_CATEGORIES = ["פתיחת שנה, היכרות וכללי בסיס", "מערכים חדשים - תחנות ציוד"];

export const CITY_TO_CLIENT: Record<string, string> = {
  "פת": "טומשין",
  "גבעתיים": "טומשין",
  "ראש העין": "טומשין",
  "באר יעקב": "טומשין",
  "גבעתיים כצנלסון": "טומשין כצנלסון",
  "הוד השרון": "עיריית הוד השרון",
  "נחל שורק": "אופק",
  "נס ציונה": "ינוקא",
};
