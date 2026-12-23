// Where a card on the pipeline board is after a drag that was refused, was not saved, or was saved and still reported
// as failed. No jsdom here: the board is called as a function with stand-ins for the hooks, and the test calls the drag
// handlers it gives to DndContext.
import type { ReactElement, ReactNode } from "react";

let slots: unknown[] = [];
let slot = 0;
let effects: (() => void)[] = [];
const mockSlot = <T,>(initial: () => T): [T, number] => {
  const i = slot++;
  if (!(i in slots)) slots[i] = initial();
  return [slots[i] as T, i];
};
const mockEffect = (run: () => void) => void effects.push(run);
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (initial: unknown) => {
    const [value, i] = mockSlot(() => (typeof initial === "function" ? initial() : initial));
    return [value, (next: unknown) => void (slots[i] = typeof next === "function" ? next(slots[i]) : next)];
  },
  useRef: (initial: unknown) => mockSlot(() => ({ current: initial }))[0],
  useEffect: (run: () => void, deps: unknown[]) => {
    const [last] = mockSlot<{ deps?: unknown[] }>(() => ({}));
    if (last.deps?.every((d, i) => d === deps[i])) return;
    last.deps = deps;
    mockEffect(run);
  },
}));
jest.mock("@dnd-kit/core", () => ({ ...jest.requireActual("@dnd-kit/core"), useSensor: jest.fn(), useSensors: jest.fn() }));
const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key: string) => key }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/actions/crm/opportunities/mark-opportunity-won", () => ({ markOpportunityWon: jest.fn() }));
jest.mock("@/actions/crm/opportunities/update-opportunity", () => ({ updateOpportunity: jest.fn() }));
jest.mock("@/actions/crm/opportunity/dashboard/set-inactive", () => ({ setInactiveOpportunity: jest.fn() }));
jest.mock("@/app/[locale]/(routes)/crm/opportunities/components/NewOpportunityForm", () => ({ NewOpportunityForm: () => null }));

import { toast } from "sonner";
import { updateOpportunity } from "@/actions/crm/opportunities/update-opportunity";
import CRMKanban from "@/app/[locale]/(routes)/crm/dashboard/_components/CRMKanban";

type Props = Record<string, any>;
type Answer = { data?: object; error?: string };

const REFUSED = "Quote approval is required before moving this deal to the Qualified stage. Request approval from the deal page first.";
const FAILED = "Failed to update opportunity";
const stages = ["new", "quote", "signing"].map((id) => ({ id, name: id, probability: 10 }));
const START = { a: "new", b: "new", c: "new", q: "quote" };

const deals = (stored: Record<string, string>) =>
  Object.entries(stored).map(([id, sales_stage]) => ({ id, name: id, status: "ACTIVE", sales_stage }));

let data: ReturnType<typeof deals>;
let tree: ReactNode;

function all(node: ReactNode, match: (props: Props) => boolean): Props[] {
  if (Array.isArray(node)) return node.flatMap((n) => all(n, match));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const { props } = node as ReactElement<Props>;
  return [...(match(props) ? [props] : []), ...all(props.children, match)];
}

function render() {
  slot = 0;
  tree = CRMKanban({ salesStages: stages as never, opportunities: data as never, crmData: {} });
  const run = effects;
  effects = [];
  if (run.length === 0) return;
  run.forEach((effect) => effect());
  render();
}

/** The cards of each column, from top to bottom. */
const board = () => {
  render();
  return Object.fromEntries(
    stages.map(({ id }) => [id, all(all(tree, (p) => p.id === id)[0].children, (p) => p.opportunity).map((p) => p.opportunity.id).join("")]),
  );
};

const handlers = () => {
  render();
  return all(tree, (p) => "onDragEnd" in p)[0];
};
const pickUp = (id: string) => handlers().onDragStart({ active: { id } });
const hover = (id: string, over: string) => handlers().onDragOver({ active: { id }, over: { id: over } });
const drop = (id: string): Promise<void> => handlers().onDragEnd({ active: { id }, over: null });
const drag = (id: string, over: string) => {
  pickUp(id);
  hover(id, over);
  return drop(id);
};

/** The page sends what the database holds, as after router.refresh() or a saved move. */
const serverSends = (stored: Record<string, string>) => {
  data = deals(stored);
  render();
};

/** The next save stays open until the test answers it. */
const openSave = () => {
  let answer!: (a: Answer) => void;
  (updateOpportunity as jest.Mock).mockReturnValueOnce(new Promise<Answer>((resolve) => (answer = resolve)));
  return answer;
};

beforeEach(() => {
  (globalThis as { React?: unknown }).React = jest.requireActual("react");
  jest.clearAllMocks();
  jest.spyOn(console, "log").mockImplementation(() => {});
  (updateOpportunity as jest.Mock).mockReset().mockResolvedValue({ data: {} });
  slots = [];
  effects = [];
  data = deals(START);
});

it.each([
  ["refused by the quote approval", REFUSED],
  ["not saved", FAILED],
])("puts the card back where it was and asks the server again: %s", async (_name, error) => {
  (updateOpportunity as jest.Mock).mockResolvedValue({ error });
  pickUp("b");
  hover("b", "q");
  expect(board()).toEqual({ new: "ac", quote: "bq", signing: "" });
  await drop("b");
  expect(updateOpportunity).toHaveBeenCalledWith({ id: "b", sales_stage: "quote" });
  expect(board()).toEqual({ new: "abc", quote: "q", signing: "" });
  expect(data).toEqual(deals(START));
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.success).not.toHaveBeenCalled();
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

it("shows the new column when the move was saved and only the event after it failed", async () => {
  (updateOpportunity as jest.Mock).mockResolvedValue({ error: FAILED });
  await drag("b", "signing");
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  serverSends({ ...START, b: "signing" });
  expect(board()).toEqual({ new: "ac", quote: "q", signing: "b" });
});

it("puts the card back without a refresh when the server cannot be reached", async () => {
  (updateOpportunity as jest.Mock).mockRejectedValue(new TypeError("Failed to fetch"));
  await drag("b", "signing");
  expect(board()).toEqual({ new: "abc", quote: "q", signing: "" });
  expect(toast.error).toHaveBeenCalledWith("somethingWentWrong");
  expect(mockRefresh).not.toHaveBeenCalled();
});

it("keeps a saved move, with no refresh of its own", async () => {
  await drag("b", "signing");
  expect(board()).toEqual({ new: "ac", quote: "q", signing: "b" });
  expect(toast.success).toHaveBeenCalledTimes(1);
  expect(mockRefresh).not.toHaveBeenCalled();
});

it("saves nothing when the card is dropped in its own column, also after a detour", async () => {
  await drag("a", "c");
  pickUp("b");
  hover("b", "signing");
  hover("b", "a");
  await drop("b");
  expect(updateOpportunity).not.toHaveBeenCalled();
  expect(board()).toEqual({ new: "bac", quote: "q", signing: "" });
});

it("puts the card back when the drag is cancelled", async () => {
  pickUp("b");
  hover("b", "signing");
  handlers().onDragCancel();
  expect(board()).toEqual({ new: "abc", quote: "q", signing: "" });
  expect(updateOpportunity).not.toHaveBeenCalled();
  serverSends({ ...START, a: "quote" });
  expect(board()).toEqual({ new: "bc", quote: "aq", signing: "" });
});

it("offers to mark a deal as lost in every stage, also when all have the same probability", () => {
  render();
  const card = (all(tree, (p) => p.opportunity)[0] as Props);
  expect(card.onThumbsDown).toEqual(expect.any(Function));
  expect(card).not.toHaveProperty("salesStages");
});

describe("two drags in a row", () => {
  it.each(["answer", "exception"])("a failed move does not undo the one saved before it: %s", async (kind) => {
    await drag("a", "signing");
    if (kind === "answer") (updateOpportunity as jest.Mock).mockResolvedValue({ error: REFUSED });
    else (updateOpportunity as jest.Mock).mockRejectedValue(new Error("network"));
    await drag("b", "quote");
    expect(board()).toEqual({ new: "bc", quote: "q", signing: "a" });
  });

  it("a refusal puts back its own card and leaves the one the user is holding", async () => {
    const answer = openSave();
    const first = drag("c", "quote");
    pickUp("q");
    hover("q", "signing");
    answer({ error: REFUSED });
    await first;
    expect(board()).toEqual({ new: "abc", quote: "", signing: "q" });
    await drop("q");
    expect(updateOpportunity).toHaveBeenLastCalledWith({ id: "q", sales_stage: "signing" });
    expect(board()).toEqual({ new: "abc", quote: "", signing: "q" });
  });

  it("a refusal does not pull back a card that was moved on in the meantime", async () => {
    const answer = openSave();
    const first = drag("a", "quote");
    await drag("a", "signing");
    answer({ error: REFUSED });
    await first;
    expect(board()).toEqual({ new: "bc", quote: "q", signing: "a" });
  });

  it("two moves of one card that both fail put it back in the stage the server has", async () => {
    const answer = openSave();
    const first = drag("b", "quote");
    (updateOpportunity as jest.Mock).mockRejectedValue(new TypeError("Failed to fetch"));
    const second = drag("b", "signing");
    answer({ error: FAILED });
    await Promise.all([first, second]);
    expect(board()).toEqual({ new: "abc", quote: "q", signing: "" });
  });

  it("a failed move goes back to the last saved stage, before new server data", async () => {
    await drag("b", "quote");
    (updateOpportunity as jest.Mock).mockRejectedValue(new TypeError("Failed to fetch"));
    await drag("b", "signing");
    expect(board().quote).toContain("b");
  });

  it("does not save the old stage when a failed move puts back the card the user is holding", async () => {
    const answer = openSave();
    const first = drag("b", "quote");
    pickUp("b");
    answer({ error: FAILED });
    await first;
    await drop("b");
    expect(updateOpportunity).toHaveBeenCalledTimes(1);
    expect(board()).toEqual({ new: "abc", quote: "q", signing: "" });
  });

  it("saves a held card dropped in the column its first move failed to reach", async () => {
    const answer = openSave();
    const first = drag("b", "quote");
    pickUp("b");
    hover("b", "signing");
    answer({ error: FAILED });
    await first;
    hover("b", "q");
    await drop("b");
    expect(updateOpportunity).toHaveBeenCalledTimes(2);
    expect(updateOpportunity).toHaveBeenLastCalledWith({ id: "b", sales_stage: "quote" });
  });

  it("shows the server's answer that arrived while another card was held and dropped in its own column", async () => {
    const answer = openSave();
    const first = drag("a", "signing");
    pickUp("b");
    hover("b", "quote");
    answer({ error: FAILED });
    await first;
    serverSends({ ...START, a: "signing" });
    expect(board()).toEqual({ new: "ac", quote: "qb", signing: "" });
    hover("b", "c");
    await drop("b");
    expect(board()).toEqual({ new: "bc", quote: "q", signing: "a" });
  });
});
