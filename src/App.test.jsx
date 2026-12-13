import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("./collab", () => ({
  connectCollab: vi.fn(),
  closeCollab: vi.fn(),
  sendOp: vi.fn(),
  sendCursor: vi.fn(),
  sendPresence: vi.fn(),
  sendReaction: vi.fn(),
}));

import App from "./App";

describe("App shell", () => {
  it("keeps zoom accessible when the toolbox is hidden", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTitle("Hide tools"));
    await user.click(screen.getByTitle("Zoom in"));
    expect(parseInt(screen.getByRole("group", { name: "Canvas view" }).querySelector("span").textContent)).toBeGreaterThan(100);
    await user.click(screen.getByTitle("Show tools"));
  });

  it("renders the top bar, toolbar and first-run templates", () => {
    render(<App />);
    expect(screen.getByText("System Design Canvas")).toBeInTheDocument();
    expect(screen.getByTitle("Rectangle (key: R)")).toBeInTheDocument();
    expect(screen.getByText("Design your system")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Blank canvas/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /URL shortener/i })).toBeInTheDocument();
  });

  it("loads a template and reveals the minimap", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /URL shortener/i }));
    expect(screen.queryByText("Design your system")).not.toBeInTheDocument();
    expect(screen.getByTitle("Minimap — click to navigate")).toBeInTheDocument();
  });

  it("opens the command palette and the shortcut sheet", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.getByPlaceholderText(/Search actions/i)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByPlaceholderText(/Search actions/i)).not.toBeInTheDocument();

    await user.keyboard("?");
    expect(screen.getByRole("dialog", { name: /Keyboard shortcuts/i })).toBeInTheDocument();
  });

  it("toggles the canvas theme from the view group", async () => {
    const user = userEvent.setup();
    render(<App />);
    const toggle = screen.getByTitle("Dark canvas");
    await user.click(toggle);
    expect(screen.getByTitle("Light canvas")).toBeInTheDocument();
  });

  it("creates a comment thread from the canvas", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTitle("Comment (key: C)"));

    const canvas = document.querySelector("canvas");
    fireEvent.pointerDown(canvas, { button: 0, clientX: 120, clientY: 90, pointerId: 1 });
    const composer = await screen.findByPlaceholderText(/Leave a comment/i);
    await user.type(composer, "Do we need a cache?");
    await user.click(screen.getByRole("button", { name: "Comment" }));

    expect(await screen.findByText("Do we need a cache?")).toBeInTheDocument();
    expect(screen.getByText("Comments")).toBeInTheDocument();
  });
});
