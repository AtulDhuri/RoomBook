/**
 * Login form DTO compatibility entry point.
 *
 * The implementation lives in auth.dto.ts with the other authentication
 * boundary parsers; both module paths expose the same contract.
 */
export {
  LOGIN_DTO_FIELDS,
  LOGIN_FORM_FIELDS,
  LoginRequestValidationError,
  parseLoginDto,
  parseLoginForm,
} from "./auth.dto";
export type { LoginDto } from "./auth.dto";
