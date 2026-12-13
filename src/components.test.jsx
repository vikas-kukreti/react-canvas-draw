import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toolbar, TopBar } from "./components";
import { TOOLS } from "./constants";

const toolbarProps = {
  tool: TOOLS.SELECT,
  onTool: vi.fn(),
  settings: { color: "#1f2328", sw: 2, fill: null },
  onSettings: vi.fn(),
  canUndo: false,
  canRedo: false,
  onUndo: vi.fn(),
  onRedo: vi.fn(),
  selectionCount: 0,
  onDelete: vi.fn(),
  onClear: vi.fn(),
  onExportJSON: vi.fn(),
  onExportPNG: vi.fn(),
  onImportClick: vi.fn(),
  zoom: 1,
  onZoomIn: vi.fn(),
  onZoomOut: vi.fn(),
  onFit: vi.fn(),
  open: true,
  onClose: vi.fn(),
};

describe("Toolbar", () => {
  it("renders every system-design tool and switches tools", async () => {
    const user = userEvent.setup();
    const onTool = vi.fn();
    render(<Toolbar {...toolbarProps} onTool={onTool} />);

    for (const name of ["Select (key: V)", "Rectangle (key: R)", "Service box (key: S)", "Database (key: B)", "Arrow (key: A)", "Text (key: T)"]) {
      expect(screen.getByTitle(name)).toBeInTheDocument();
    }

    await user.click(screen.getByTitle("Rectangle (key: R)"));
    expect(onTool).toHaveBeenCalledWith(TOOLS.RECT);
  });

  it("disables undo/redo/delete when unavailable", () => {
    render(<Toolbar {...toolbarProps} />);
    expect(screen.getByTitle(/Undo/)).toBeDisabled();
    expect(screen.getByTitle(/Redo/)).toBeDisabled();
    expect(screen.getByTitle(/Delete selected/)).toBeDisabled();
  });

  it("shows the zoom level", () => {
    render(<Toolbar {...toolbarProps} zoom={1.75} />);
    expect(screen.getByText("175%")).toBeInTheDocument();
  });

  it("can be collapsed", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Toolbar {...toolbarProps} onClose={onClose} />);
    await user.click(screen.getByTitle("Hide tools"));
    expect(onClose).toHaveBeenCalled();
  });
});

describe("TopBar", () => {
  it("shows the room, status and collaborators", () => {
    render(
      <TopBar
        name="Ada"
        onNameChange={() => {}}
        status="connected"
        peers={[{ name: "Grace", color: "#29a383" }]}
        room="abc123"
        onCopyLink={() => {}}
        copied={false}
      />
    );
    expect(screen.getByText(/room \/ abc123/)).toBeInTheDocument();
    expect(screen.getByText("connected")).toBeInTheDocument();
    expect(screen.getByText("G")).toBeInTheDocument();
  });
});
