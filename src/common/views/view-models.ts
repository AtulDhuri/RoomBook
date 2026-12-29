/**
 * Shared server-rendered view contracts.
 *
 * Controllers and exception handlers pass plain objects to Handlebars. The
 * common layout only uses escaped `{{value}}` output, so every value must be
 * treated as text rather than markup.
 */

export type StaffRole = "Admin" | "Staff";

export interface NavigationItem {
  label: string;
  href: string;
  active: boolean;
}

export interface FeedbackViewModel {
  kind: "success" | "error";
  text: string;
}

export interface ErrorSummaryItem {
  message: string;
  href?: string;
}

export interface ErrorSummaryViewModel {
  title?: string;
  items: ErrorSummaryItem[];
}

export interface LayoutViewModel {
  productName: string;
  displayName: string;
  role: StaffRole;
  navigation: NavigationItem[];
  mainContent?: unknown;
  csrfToken?: string;
  feedback?: FeedbackViewModel;
}

export interface ErrorPageViewModel {
  pageTitle?: string;
  productName?: string;
  /** Fixed, safe explanatory copy for generic error pages. */
  errorMessage?: string;
  /** Field-level validation messages only; never submitted field values. */
  fieldErrors?: FieldErrorViewModel[];
  /** Escaped, non-password form values preserved after a failed submission. */
  safeValues?: SafeValueViewModel[];
  /** A restricted session was refused: offer password change and sign-out. */
  passwordChangeRequired?: boolean;
  /** The presented session is no longer valid: offer sign-in. */
  sessionExpired?: boolean;
}

export interface FieldErrorViewModel {
  /** Plain-language field label, not an implementation identifier. */
  field?: string;
  message: string;
}

export interface SafeValueViewModel {
  name: string;
  label: string;
  value: string;
}