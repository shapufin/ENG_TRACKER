import { describe, expect, it, vi } from "vitest";
import { handleRejectConfirm } from "./teamManagementHelpers";

type Options = { onSuccess?: () => void };

const run = (succeeds: boolean) => {
  const onClear = vi.fn();
  const mutate = vi.fn((_payload: unknown, options?: Options) => {
    if (succeeds) options?.onSuccess?.();
  });
  handleRejectConfirm(
    { id: 4, type: "leave" },
    "Cover",
    { otReject: { mutate }, sbReject: { mutate }, leaveReject: { mutate } },
    onClear
  );
  return { mutate, onClear };
};

describe("handleRejectConfirm", () => {
  it("clears the dialog once the server accepts the rejection", () => {
    const { mutate, onClear } = run(true);
    expect(mutate).toHaveBeenCalledWith({ id: 4, reason: "Cover" }, expect.anything());
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("keeps the dialog and its reason when the request fails", () => {
    expect(run(false).onClear).not.toHaveBeenCalled();
  });
});
