import type { FormSubmitEvent } from "@nuxt/ui";
import { describe, expect, test } from "vitest";
import { AuthError } from "../../api/auth";
import { useAuthSubmit } from "../../composables/auth/authSubmit";

/** The event of a form whose schema parsed the given values. */
function submitted<T>(data: T): FormSubmitEvent<T> {
  return Object.assign(new SubmitEvent("submit"), { data });
}

describe("useAuthSubmit", () => {
  test("shows a failure of the request in the form, and runs nothing after it", async () => {
    let ranAfter = false;
    const { failure, pending, submit } = useAuthSubmit(
      async () => {
        throw new AuthError("wrongCredentials");
      },
      () => {
        ranAfter = true;
      },
    );

    await submit(submitted({}));

    expect(failure.value).toBe("wrongCredentials");
    expect(pending.value).toBe(false);
    expect(ranAfter).toBe(false);
  });

  test("does not show a failure after a successful request as an authentication failure", async () => {
    const afterSignIn = new Error("The navigation after the sign-in failed.");
    const { failure, pending, submit } = useAuthSubmit(
      async (values: { email: string }) => values.email,
      () => {
        throw afterSignIn;
      },
    );

    const outcome = submit(submitted({ email: "ana@example.org" }));

    await expect(outcome).rejects.toBe(afterSignIn);
    expect(failure.value).toBeNull();
    expect(pending.value).toBe(false);
  });

  test("hands the answer of the request and the values to what runs after it", async () => {
    const seen: unknown[] = [];
    const { submit } = useAuthSubmit(
      async () => "confirmEmail",
      (answer, values) => {
        seen.push(answer, values);
      },
    );

    await submit(submitted({ email: "ana@example.org" }));

    expect(seen).toEqual(["confirmEmail", { email: "ana@example.org" }]);
  });
});
