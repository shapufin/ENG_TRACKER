import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type React from "react";
import { useHoursLogSubmit } from "./useHoursLogSubmit";

describe("useHoursLogSubmit", () => {
  it("submits create payload with admin user when not editing and stops when validation fails", () => {
    const createMutate = vi.fn();
    const updateMutate = vi.fn();

    const { result, rerender } = renderHook(
      ({ valid }: { valid: boolean }) =>
        useHoursLogSubmit({
          validateForm: () => valid,
          buildPayload: () => ({ date: "2026-11-15", hours: 2 }),
          editing: null,
          form: { user: "7" },
          isAdmin: true,
          updateMutation: { mutate: updateMutate },
          createMutation: { mutate: createMutate },
        }),
      { initialProps: { valid: false } }
    );

    const preventDefault = vi.fn();
    result.current({ preventDefault } as unknown as React.FormEvent);
    expect(preventDefault).toHaveBeenCalled();
    expect(createMutate).not.toHaveBeenCalled();

    rerender({ valid: true });
    result.current({ preventDefault } as unknown as React.FormEvent);
    expect(createMutate).toHaveBeenCalledWith({ date: "2026-11-15", hours: 2, user: 7 });
    expect(updateMutate).not.toHaveBeenCalled();
  });

  it("submits updateMutation when editing", () => {
    const createMutate = vi.fn();
    const updateMutate = vi.fn();

    const { result } = renderHook(() =>
      useHoursLogSubmit({
        validateForm: () => true,
        buildPayload: () => ({ date: "2026-11-15", hours: 3 }),
        editing: { id: 99 },
        form: { user: "7" },
        isAdmin: true,
        updateMutation: { mutate: updateMutate },
        createMutation: { mutate: createMutate },
      })
    );

    result.current({ preventDefault: vi.fn() } as unknown as React.FormEvent);
    expect(updateMutate).toHaveBeenCalledWith({
      id: 99,
      payload: { date: "2026-11-15", hours: 3 },
    });
    expect(createMutate).not.toHaveBeenCalled();
  });
});
