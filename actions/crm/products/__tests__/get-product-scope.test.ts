jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn() },
    crm_Products: { findUnique: jest.fn() },
  },
}));

import { getSession } from "@/lib/auth-server";
import { prismadb } from "@/lib/prisma";
import { getProduct } from "../get-product";

// A uuid: the reader returns null for any other id before it queries.
const ID = "11111111-1111-1111-1111-111111111111";

const gs = getSession as jest.MockedFunction<typeof getSession>;
const fu = prismadb.users.findUnique as jest.MockedFunction<typeof prismadb.users.findUnique>;
const findProd = prismadb.crm_Products.findUnique as jest.MockedFunction<typeof prismadb.crm_Products.findUnique>;

beforeEach(() => {
  jest.clearAllMocks();
});

describe("getProduct auth gate", () => {
  it("returns null when unauthenticated", async () => {
    gs.mockResolvedValue(null as any);
    const res = await getProduct(ID);
    expect(res).toBeNull();
    expect(findProd).not.toHaveBeenCalled();
  });

  it("returns row when authenticated", async () => {
    gs.mockResolvedValue({ user: { id: "u" } } as any);
    fu.mockResolvedValue({ id: "u", role: "user" } as any);
    findProd.mockResolvedValue({ id: ID, name: "Widget" } as any);
    const res = await getProduct(ID);
    expect(res).toMatchObject({ id: ID });
    expect(findProd).toHaveBeenCalled();
  });
});
