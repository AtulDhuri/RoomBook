import { isNewPasswordAllowed, PasswordService } from "../../../src/auth/password.service";

describe("new password policy", () => {
  it.each([
    "123456",
    "1234567",
    "12345678",
    "87654321",
    "1234567890",
    "abcdefgh",
    "aaaaaaaa",
    "abababab",
    "password",
    "PASSWORD1",
    "password123",
    "Passw0rd123",
    "Welcome@2026",
    "qwerty123",
    "admin@123",
    "1qaz2wsx",
  ])("rejects %s", (password) => {
    expect(isNewPasswordAllowed(password)).toBe(false);
  });

  it.each(["Qa-admin-pass-1", "blue-kettle-91", "Meera-Lotus-42", "correct horse battery", "नमस्ते-दुनिया-१२"])(
    "accepts %s",
    (password) => {
      expect(isNewPasswordAllowed(password)).toBe(true);
    },
  );

  it("refuses to hash a common password but still verifies existing ones", async () => {
    const service = new PasswordService();
    await expect(service.hash("password123")).rejects.toThrow(/common password/);
    // A hash made under the earlier 6-character rule.
    const { hash } = require("argon2");
    await expect(service.verify(await hash("123456"), "123456")).resolves.toBe(true);
  });
});
