/**
 * Password-change form DTO compatibility entry point.
 *
 * The implementation lives in auth.dto.ts with the other authentication
 * boundary parsers; both module paths expose the same contract.
 */
export {
  PASSWORD_CHANGE_DTO_FIELDS,
  PASSWORD_CHANGE_FORM_FIELDS,
  PasswordChangeRequestValidationError,
  parsePasswordChangeDto,
  parsePasswordChangeForm,
} from "./auth.dto";
export type { PasswordChangeDto } from "./auth.dto";
