import { describe, expect, it } from "vitest";
import { nomAffiche } from "./nomAffiche";

describe("nomAffiche", () => {
  it("préfère le nom court", () => {
    expect(nomAffiche({ nom: "Console lumière grandMA DMX", nom_court: "grandMA" })).toBe("grandMA");
  });
  it("retombe sur le nom complet sans nom court", () => {
    expect(nomAffiche({ nom: "Console", nom_court: null })).toBe("Console");
    expect(nomAffiche({ nom: "Console" })).toBe("Console");
  });
});
