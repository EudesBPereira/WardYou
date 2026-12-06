import { test } from "node:test";
import assert from "node:assert/strict";
import { deleteAccountErrorKey, isRetryableInDialog } from "./deleteAccount.ts";

const api = (status: number, code?: string) => ({ name: "ApiError", status, code });

test("senha errada e senha ausente tem mensagem propria", () => {
  assert.equal(deleteAccountErrorKey(api(403, "INVALID_PASSWORD")), "privacy.deleteError.wrongPassword");
  assert.equal(deleteAccountErrorKey(api(400, "PASSWORD_REQUIRED")), "privacy.deleteError.passwordRequired");
});

test("unico responsavel com criancas: orienta, nao deixa tentar de novo no dialogo", () => {
  const k = deleteAccountErrorKey(api(409, "CHILDREN_WITHOUT_GUARDIAN"));
  assert.equal(k, "privacy.deleteError.childrenWithoutGuardian");
  assert.equal(isRetryableInDialog(k), false);
});

test("429, rede e desconhecido", () => {
  assert.equal(deleteAccountErrorKey(api(429, "TooManyRequests")), "privacy.deleteError.tooMany");
  assert.equal(deleteAccountErrorKey(new TypeError("Network request failed")), "privacy.deleteError.network");
  assert.equal(deleteAccountErrorKey(api(500)), "privacy.deleteError.generic");
  assert.equal(deleteAccountErrorKey(undefined), "privacy.deleteError.generic");
  assert.equal(isRetryableInDialog("privacy.deleteError.network"), true);
});
