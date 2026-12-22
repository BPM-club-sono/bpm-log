import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "./Toast";

function Bouton() {
  const { toast } = useToast();
  return <button onClick={() => toast("Panne enregistrée", "success")}>go</button>;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("le toast sort en fondu avant de quitter la page", () => {
  render(
    <ToastProvider>
      <Bouton />
    </ToastProvider>,
  );
  act(() => screen.getByText("go").click());
  expect(screen.getByRole("status")).not.toHaveAttribute("data-sort");
  act(() => void vi.advanceTimersByTime(3000));
  expect(screen.getByRole("status")).toHaveAttribute("data-sort", "true");
  act(() => void vi.advanceTimersByTime(200));
  expect(screen.queryByRole("status")).toBeNull();
});
