import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_RATE_ENTRIES,
  checkLoginRateLimit,
  clearLoginFailures,
  createSessionToken,
  recordLoginFailure,
  verifyPasscode,
  verifySessionToken
} from "../server/auth.js";

test("verifyPasscode distinguishes family and guest passwords and prioritizes family if identical", async () => {
  const env = {
    KITCHEN_PASSWORD: "family-secret-123",
    GUEST_PASSWORD: "guest-share-456",
    AUTH_SECRET: "unit-test-secret"
  };

  assert.deepEqual(await verifyPasscode("family-secret-123", env), {
    ok: true,
    role: "family"
  });
  assert.deepEqual(await verifyPasscode("guest-share-456", env), {
    ok: true,
    role: "guest"
  });
  assert.deepEqual(await verifyPasscode("wrong", env), {
    ok: false,
    role: null
  });

  const sameEnv = {
    KITCHEN_PASSWORD: "same",
    GUEST_PASSWORD: "same"
  };
  assert.deepEqual(await verifyPasscode("same", sameEnv), {
    ok: true,
    role: "family"
  });
});

test("changing or removing GUEST_PASSWORD immediately invalidates guest tokens while keeping family tokens valid", async () => {
  const env = {
    KITCHEN_PASSWORD: "family-secret-123",
    GUEST_PASSWORD: "guest-share-v1",
    AUTH_SECRET: "unit-test-secret"
  };

  const familyToken = await createSessionToken(env, "family");
  const guestToken = await createSessionToken(env, "guest");

  assert.deepEqual(await verifySessionToken(familyToken, env), {
    valid: true,
    role: "family"
  });
  assert.deepEqual(await verifySessionToken(guestToken, env), {
    valid: true,
    role: "guest"
  });

  // Rotate guest password
  const rotatedGuestEnv = { ...env, GUEST_PASSWORD: "guest-share-v2" };
  assert.deepEqual(await verifySessionToken(guestToken, rotatedGuestEnv), {
    valid: false,
    role: null
  });
  assert.deepEqual(await verifySessionToken(familyToken, rotatedGuestEnv), {
    valid: true,
    role: "family"
  });

  // Disable guest password completely
  const disabledGuestEnv = { ...env, GUEST_PASSWORD: "" };
  assert.deepEqual(await verifySessionToken(guestToken, disabledGuestEnv), {
    valid: false,
    role: null
  });
  assert.deepEqual(await verifySessionToken(familyToken, disabledGuestEnv), {
    valid: true,
    role: "family"
  });
});

test("login rate limiter blocks IP after 8 consecutive failures and clears on success", () => {
  const ip = "203.0.113.77";
  clearLoginFailures(ip);

  for (let i = 0; i < 7; i += 1) {
    const fail = recordLoginFailure(ip, 10_000 + i * 100);
    assert.equal(fail.blocked, false);
    assert.equal(checkLoginRateLimit(ip, 10_000 + i * 100).allowed, true);
  }

  const eighth = recordLoginFailure(ip, 11_000);
  assert.equal(eighth.blocked, true);
  assert.equal(checkLoginRateLimit(ip, 12_000).allowed, false);

  clearLoginFailures(ip);
  assert.equal(checkLoginRateLimit(ip, 12_000).allowed, true);
});

test("login rate limiter preserves blocked IPs ahead of unblocked entries when table overflows", () => {
  const blockedIp = "198.51.100.1";
  const fillerIps = [];
  const baseNow = 50_000;
  try {
    clearLoginFailures(blockedIp);
    for (let i = 0; i < 8; i += 1) {
      recordLoginFailure(blockedIp, baseNow + i);
    }
    assert.equal(checkLoginRateLimit(blockedIp, baseNow + 100).allowed, false);

    for (let i = 0; i < MAX_RATE_ENTRIES + 50; i += 1) {
      const fakeIp = `203.0.113.${i}`;
      fillerIps.push(fakeIp);
      recordLoginFailure(fakeIp, baseNow + 200 + i);
    }

    // Blocked IP must still remain blocked despite > MAX_RATE_ENTRIES single-failure floods
    assert.equal(checkLoginRateLimit(blockedIp, baseNow + 5000).allowed, false);
  } finally {
    clearLoginFailures(blockedIp);
    for (const ip of fillerIps) {
      clearLoginFailures(ip);
    }
  }
});
