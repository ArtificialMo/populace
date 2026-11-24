import { describe, expect, it } from "vitest";
import { oauth1Header } from "../../scripts/lib/x.ts";

describe("OAuth 1.0a signing", () => {
  it("matches the reference signature from the X developer docs", () => {
    // Example from "Creating a signature" (developer.x.com).
    Object.assign(process.env, {
      X_API_KEY: "xvz1evFS4wEEPTGEFPHBog",
      X_API_SECRET: "kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw",
      X_ACCESS_TOKEN: "370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb",
      X_ACCESS_SECRET: "LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE",
    });
    const h = oauth1Header(
      "POST",
      "https://api.twitter.com/1.1/statuses/update.json?include_entities=true",
      { status: "Hello Ladies + Gentlemen, a signed OAuth request!" },
      "kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg",
      "1318622958",
    );
    expect(h).toContain(`oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"`);
  });
});
