import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  TEAM_ROLES,
  canAssignRole,
  canManageMembers,
  canMutateMember,
  isLastOwner,
  isTeamRole,
} from "./team-permissions";

const teamRoleArb = fc.constantFrom(...TEAM_ROLES);
const anyRoleArb = fc.oneof(teamRoleArb, fc.string());

describe("isTeamRole", () => {
  it("accepts owner, admin, and member", () => {
    expect(isTeamRole("owner")).toBe(true);
    expect(isTeamRole("admin")).toBe(true);
    expect(isTeamRole("member")).toBe(true);
  });

  it("rejects unknown roles", () => {
    expect(isTeamRole("guest")).toBe(false);
    expect(isTeamRole("")).toBe(false);
  });
});

describe("canManageMembers", () => {
  it("allows owner and admin only", () => {
    expect(canManageMembers("owner")).toBe(true);
    expect(canManageMembers("admin")).toBe(true);
    expect(canManageMembers("member")).toBe(false);
  });
});

describe("canMutateMember", () => {
  it("lets owners change anyone", () => {
    expect(canMutateMember("owner", "owner")).toBe(true);
    expect(canMutateMember("owner", "admin")).toBe(true);
    expect(canMutateMember("owner", "member")).toBe(true);
  });

  it("lets admins change non-owners only", () => {
    expect(canMutateMember("admin", "admin")).toBe(true);
    expect(canMutateMember("admin", "member")).toBe(true);
    expect(canMutateMember("admin", "owner")).toBe(false);
  });

  it("blocks members from mutating anyone", () => {
    expect(canMutateMember("member", "member")).toBe(false);
    expect(canMutateMember("member", "admin")).toBe(false);
  });
});

describe("canAssignRole", () => {
  it("lets owners assign any role", () => {
    expect(canAssignRole("owner", "owner")).toBe(true);
    expect(canAssignRole("owner", "admin")).toBe(true);
    expect(canAssignRole("owner", "member")).toBe(true);
  });

  it("lets admins assign admin or member only", () => {
    expect(canAssignRole("admin", "admin")).toBe(true);
    expect(canAssignRole("admin", "member")).toBe(true);
    expect(canAssignRole("admin", "owner")).toBe(false);
  });

  it("blocks members from assigning roles", () => {
    expect(canAssignRole("member", "member")).toBe(false);
  });
});

describe("isLastOwner", () => {
  it("is true only for an owner when count is at most one", () => {
    expect(isLastOwner("owner", 1)).toBe(true);
    expect(isLastOwner("owner", 0)).toBe(true);
    expect(isLastOwner("owner", 2)).toBe(false);
    expect(isLastOwner("admin", 1)).toBe(false);
  });
});

describe("team permission properties", () => {
  it("isTeamRole matches exactly the known role set", () => {
    fc.assert(
      fc.property(fc.string(), (role) => {
        expect(isTeamRole(role)).toBe(
          (TEAM_ROLES as readonly string[]).includes(role),
        );
      }),
    );
  });

  it("only owners and admins may manage members", () => {
    fc.assert(
      fc.property(anyRoleArb, (role) => {
        expect(canManageMembers(role)).toBe(
          role === "owner" || role === "admin",
        );
      }),
    );
  });

  it("members and unknown roles never mutate or assign", () => {
    fc.assert(
      fc.property(anyRoleArb, teamRoleArb, (actor, target) => {
        fc.pre(actor !== "owner" && actor !== "admin");
        expect(canMutateMember(actor, target)).toBe(false);
        expect(canAssignRole(actor, target)).toBe(false);
      }),
    );
  });

  it("admins never mutate owners or assign owner", () => {
    fc.assert(
      fc.property(teamRoleArb, (target) => {
        expect(canMutateMember("admin", target)).toBe(target !== "owner");
        expect(canAssignRole("admin", target)).toBe(target !== "owner");
      }),
    );
  });

  it("owners may mutate anyone and assign any team role", () => {
    fc.assert(
      fc.property(anyRoleArb, teamRoleArb, (target, next) => {
        expect(canMutateMember("owner", target)).toBe(true);
        expect(canAssignRole("owner", next)).toBe(true);
      }),
    );
  });

  it("isLastOwner is only about depleting owners", () => {
    fc.assert(
      fc.property(anyRoleArb, fc.integer({ min: 0, max: 20 }), (role, count) => {
        expect(isLastOwner(role, count)).toBe(
          role === "owner" && count <= 1,
        );
      }),
    );
  });
});
