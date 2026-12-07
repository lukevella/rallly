import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { domAnimation, LazyMotion } from "motion/react";
import { I18nProvider } from "@/i18n/client";
import app from "../../public/locales/en/app.json";
import {
  ListSelectionArea,
  ListSelectionBar,
  ListSelectionCheckbox,
  ListSelectionProvider,
  useListSelection,
} from "./list-selection";

const resources = { en: { app } };

function Probe({ forgetId }: { forgetId: string }) {
  const { selection, forget } = useListSelection();
  return (
    <>
      <button type="button" onClick={() => forget(forgetId)}>
        Forget {forgetId}
      </button>
      <pre data-testid="selection">{JSON.stringify(selection)}</pre>
    </>
  );
}

function List({
  ids = ["a", "b", "c"],
  total = 5,
  scope = "all",
}: {
  ids?: string[];
  total?: number;
  scope?: string;
}) {
  return (
    <I18nProvider locale="en" resources={resources}>
      <ListSelectionProvider scope={scope}>
        <ListSelectionArea data-testid="area">
          {ids.map((id) => (
            <ListSelectionCheckbox key={id} id={id} label={`Select ${id}`} />
          ))}
          <ListSelectionBar total={total}>
            <button type="button">Delete</button>
          </ListSelectionBar>
        </ListSelectionArea>
        <Probe forgetId="a" />
      </ListSelectionProvider>
    </I18nProvider>
  );
}

const row = (id: string) =>
  screen.getByRole("checkbox", { name: `Select ${id}` });
const button = (name: string) => screen.getByRole("button", { name });
const bar = () => screen.queryByRole("group", { name: "Bulk actions" });
const selection = () =>
  JSON.parse(screen.getByTestId("selection").textContent ?? "");

describe("list selection", () => {
  it("counts ticked rows and closes when none are left", async () => {
    const user = userEvent.setup();
    render(<List />);
    expect(bar()).not.toBeInTheDocument();

    await user.click(row("a"));
    await user.click(row("b"));
    expect(bar()).toHaveTextContent("2 selected");

    await user.click(row("a"));
    await user.click(row("b"));
    expect(bar()).not.toBeInTheDocument();
  });

  it("keeps the selection when the rows change", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<List />);
    await user.click(row("a"));

    rerender(<List ids={["d", "e"]} />);
    expect(bar()).toHaveTextContent("1 selected");
    expect(row("d")).not.toBeChecked();

    rerender(<List />);
    expect(row("a")).toBeChecked();
  });

  it("clears when the scope changes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<List />);
    await user.click(row("a"));

    rerender(<List scope="invite" />);
    expect(bar()).not.toBeInTheDocument();
    expect(row("a")).not.toBeChecked();
  });

  it("selects everything, minus rows unticked afterwards", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<List />);
    await user.click(row("a"));
    await user.click(button("Select all 5"));
    expect(bar()).toHaveTextContent("5 selected");
    expect(row("c")).toBeChecked();

    await user.click(row("b"));
    expect(bar()).toHaveTextContent("4 selected");
    expect(selection()).toEqual({ mode: "all", excludedIds: ["b"] });

    rerender(<List ids={["d", "e"]} />);
    expect(row("d")).toBeChecked();
  });

  it("selects nothing once every row is unticked after select all", async () => {
    const user = userEvent.setup();
    render(<List total={3} />);
    await user.click(row("a"));
    await user.click(button("Select all 3"));
    for (const id of ["a", "b", "c"]) {
      await user.click(row(id));
    }
    expect(bar()).not.toBeInTheDocument();
    expect(selection()).toEqual({ mode: "some", ids: [] });
  });

  it("offers select all only while something is unselected", async () => {
    const user = userEvent.setup();
    render(<List total={3} />);
    await user.click(row("a"));
    await user.click(row("b"));
    expect(button("Select all 3")).toBeInTheDocument();

    await user.click(row("c"));
    expect(bar()).toHaveTextContent("3 selected");
    expect(
      screen.queryByRole("button", { name: "Select all 3" }),
    ).not.toBeInTheDocument();
  });

  it("drops a row that no longer exists", async () => {
    const user = userEvent.setup();
    render(<List />);
    await user.click(row("a"));
    await user.click(row("b"));
    await user.click(button("Forget a"));
    expect(bar()).toHaveTextContent("1 selected");
  });

  it("drops an excluded row that no longer exists", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<List />);
    await user.click(row("b"));
    await user.click(button("Select all 5"));
    await user.click(row("a"));
    await user.click(button("Forget a"));
    rerender(<List ids={["b", "c"]} total={4} />);
    expect(bar()).toHaveTextContent("4 selected");
  });

  it("moves focus to the list when cleared", async () => {
    const user = userEvent.setup();
    render(<List />);
    await user.click(row("a"));
    await user.click(button("Clear selection"));
    expect(bar()).not.toBeInTheDocument();
    expect(screen.getByTestId("area")).toHaveFocus();
  });

  it("leaves with its last count and can't be used on the way out", async () => {
    const user = userEvent.setup();
    render(
      <LazyMotion features={domAnimation}>
        <List />
      </LazyMotion>,
    );
    await user.click(row("a"));
    await user.click(row("b"));
    await user.click(button("Clear selection"));

    expect(bar()).toHaveTextContent("2 selected");
    expect(bar()).toHaveAttribute("inert");
    expect(screen.getByTestId("area")).toHaveFocus();
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
  });

  it("can be used again when a row is ticked on the way out", async () => {
    const user = userEvent.setup();
    render(
      <LazyMotion features={domAnimation}>
        <List />
      </LazyMotion>,
    );
    await user.click(row("a"));
    await user.click(button("Clear selection"));
    await user.click(row("b"));

    expect(bar()).toHaveTextContent("1 selected");
    expect(bar()).not.toHaveAttribute("inert");
  });

  it("keeps focus in the bar when select all hides its own button", async () => {
    const user = userEvent.setup();
    render(<List />);
    await user.click(row("a"));
    await user.click(button("Select all 5"));
    expect(bar()).toContainElement(document.activeElement as HTMLElement);
  });
});
