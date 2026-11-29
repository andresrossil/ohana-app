import test from "node:test";
import assert from "node:assert/strict";
import { invitationMessage, registrationUrl, whatsAppInvitation } from "../src/user-invitation.ts";

test("includes the administrative signup URL on its own line", () => {
  const message = invitationMessage("María", "OHANA & Cía", "maria@example.invalid");
  assert.ok(message.startsWith("¡Hola, María!"));
  assert.ok(message.includes("OHANA & Cía"));
  assert.ok(message.includes("maria@example.invalid"));
  assert.ok(message.includes(`\n\n${registrationUrl}\n\n`));
  assert.equal(new URL(registrationUrl).searchParams.get("auth"), "register");
});

test("encodes the same message with or without a recipient", () => {
  const message = invitationMessage("María", "OHANA & Cía", "maria@example.invalid");
  for (const [phone, path] of [["+50255550123", "/50255550123"], ["", "/"]]) {
    const url = new URL(whatsAppInvitation(message, phone));
    assert.equal(url.origin, "https://wa.me");
    assert.equal(url.pathname, path);
    assert.equal(url.searchParams.get("text"), message);
  }
});
