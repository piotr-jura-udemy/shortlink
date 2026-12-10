import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { signInSchema, signUpSchema } from "./auth-schemas";

describe("signUpSchema", () => {
  it("accepts a valid signup payload", () => {
    expect(
      signUpSchema.parse({
        name: "Ada",
        email: "ada@example.com",
        password: "password123",
      }),
    ).toEqual({
      name: "Ada",
      email: "ada@example.com",
      password: "password123",
    });
  });

  it("rejects short passwords", () => {
    const result = signUpSchema.safeParse({
      name: "Ada",
      email: "ada@example.com",
      password: "short",
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid emails", () => {
    const result = signUpSchema.safeParse({
      name: "Ada",
      email: "not-an-email",
      password: "password123",
    });
    expect(result.success).toBe(false);
  });
});

describe("signInSchema", () => {
  it("accepts email and password", () => {
    expect(
      signInSchema.parse({
        email: "ada@example.com",
        password: "password123",
      }),
    ).toEqual({
      email: "ada@example.com",
      password: "password123",
    });
  });

  it("rejects empty password", () => {
    const result = signInSchema.safeParse({
      email: "ada@example.com",
      password: "",
    });
    expect(result.success).toBe(false);
  });
});

describe("auth schema properties", () => {
  it("signUpSchema enforces password length 8..128", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 160 }), (password) => {
        const result = signUpSchema.safeParse({
          name: "Ada",
          email: "ada@example.com",
          password,
        });
        expect(result.success).toBe(
          password.length >= 8 && password.length <= 128,
        );
      }),
    );
  });

  it("signUpSchema trims names and rejects blank ones", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (name) => {
        const trimmed = name.trim();
        const result = signUpSchema.safeParse({
          name,
          email: "ada@example.com",
          password: "password123",
        });
        if (trimmed.length === 0 || trimmed.length > 100) {
          expect(result.success).toBe(false);
        } else {
          expect(result.success).toBe(true);
          if (result.success) {
            expect(result.data.name).toBe(trimmed);
          }
        }
      }),
    );
  });

  it("signInSchema accepts any non-empty password with a valid email", () => {
    const emailArb = fc
      .tuple(
        fc.stringMatching(/^[a-z]{1,12}$/),
        fc.stringMatching(/^[a-z]{1,12}$/),
      )
      .map(([local, domain]) => `${local}@${domain}.com`);

    fc.assert(
      fc.property(
        emailArb,
        fc.string({ minLength: 1, maxLength: 64 }),
        (email, password) => {
          const result = signInSchema.safeParse({ email, password });
          expect(result.success).toBe(true);
        },
      ),
    );
  });
});
