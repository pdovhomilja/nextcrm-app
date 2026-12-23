jest.mock("@/lib/auth-server", () => ({
  getSession: jest.fn().mockResolvedValue({ user: { id: "admin-1" } }),
}));

// Jest runs in node environment — mock Prisma
jest.mock("@/lib/prisma", () => ({
  prismadb: {
    users: { findUnique: jest.fn().mockResolvedValue({ id: "admin-1", role: "admin" }) },
    crm_Industry_Type: {
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    crm_Contact_Types: {
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    crm_Lead_Sources: {
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    crm_Lead_Statuses: {
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    crm_Lead_Types: {
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    crm_Opportunities_Type: {
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    crm_Opportunities_Sales_Stages: {
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

import { prismadb as prisma } from "@/lib/prisma";
import {
  getConfigValues,
  createConfigValue,
  updateConfigValue,
  deleteConfigValue,
} from "../app/[locale]/(routes)/admin/crm-settings/_actions/crm-settings";

const mockPrisma = prisma as jest.Mocked<typeof prisma>;

describe("getConfigValues", () => {
  it("returns contact types with usageCount", async () => {
    (mockPrisma.crm_Contact_Types.findMany as jest.Mock).mockResolvedValue([
      { id: "1", name: "Customer", _count: { contacts: 5 } },
    ]);
    const result = await getConfigValues("contactType");
    expect(result).toEqual([{ id: "1", name: "Customer", usageCount: 5 }]);
  });

  it("returns lead statuses with usageCount", async () => {
    (mockPrisma.crm_Lead_Statuses.findMany as jest.Mock).mockResolvedValue([
      { id: "2", name: "New", _count: { leads: 3 } },
    ]);
    const result = await getConfigValues("leadStatus");
    expect(result).toEqual([{ id: "2", name: "New", usageCount: 3 }]);
  });
});

describe("createConfigValue", () => {
  it("creates a new contact type", async () => {
    (mockPrisma.crm_Contact_Types.create as jest.Mock).mockResolvedValue({});
    await createConfigValue("contactType", "Investor");
    expect(mockPrisma.crm_Contact_Types.create).toHaveBeenCalledWith({
      data: { name: "Investor", v: 0 },
    });
  });

  it("rejects empty name", async () => {
    await expect(createConfigValue("contactType", "")).rejects.toThrow();
  });

  it("rejects name over 100 characters", async () => {
    await expect(createConfigValue("contactType", "x".repeat(101))).rejects.toThrow();
  });
});

describe("updateConfigValue", () => {
  it("updates the name of a config value", async () => {
    (mockPrisma.crm_Contact_Types.update as jest.Mock).mockResolvedValue({});
    await updateConfigValue("contactType", "id-1", "New Name");
    expect(mockPrisma.crm_Contact_Types.update).toHaveBeenCalledWith({
      where: { id: "id-1" },
      data: { name: "New Name" },
    });
  });

  it("rejects empty name", async () => {
    await expect(updateConfigValue("contactType", "id-1", "")).rejects.toThrow();
  });
});

// The rest of deleteConfigValue is tested on Postgres in __tests__/crm/settings-replacement-db.test.ts
describe("deleteConfigValue", () => {
  it("rejects if replacementId equals id", async () => {
    await expect(deleteConfigValue("contactType", "id-1", "id-1")).rejects.toThrow();
  });

  it("refuses to delete the last value", async () => {
    const values = { count: jest.fn().mockResolvedValue(1), delete: jest.fn() };
    (mockPrisma.$transaction as jest.Mock).mockImplementation((run) => run({ crm_Contact_Types: values }));
    expect(await deleteConfigValue("contactType", "id-1")).toEqual({ error: "lastValue" });
    expect(values.delete).not.toHaveBeenCalled();
  });
});

describe("salesStage probability", () => {
  const stages = mockPrisma.crm_Opportunities_Sales_Stages as unknown as Record<"findMany" | "create" | "update", jest.Mock>;
  const save = {
    create: (probability?: unknown) => createConfigValue("salesStage", "Offer", null, probability as number),
    update: (probability?: unknown) => updateConfigValue("salesStage", "s1", "Offer", null, probability as number),
  };
  beforeEach(() => jest.clearAllMocks());

  it("is listed for sales stages, 0 and not set apart, and for no other type", async () => {
    const row = { id: "s1", name: "Offer", stage_kind: null, _count: { assigned_opportunities_sales_stage: 0 } };
    stages.findMany.mockResolvedValue([{ ...row, probability: 0 }, { ...row, probability: null }]);
    expect((await getConfigValues("salesStage")).map((v) => v.probability)).toEqual([0, null]);
    (mockPrisma.crm_Lead_Types.findMany as jest.Mock).mockResolvedValue([{ id: "1", name: "A", probability: 5, _count: { leads: 0 } }]);
    expect((await getConfigValues("leadType"))[0]).not.toHaveProperty("probability");
  });

  describe.each(["create", "update"] as const)("%s", (method) => {
    it.each([0, 40, 100, null])("saves %s", async (probability) => {
      await save[method](probability);
      expect(stages[method].mock.calls[0][0].data).toMatchObject({ probability });
    });

    it("leaves it alone when it is not sent", async () => {
      await save[method]();
      expect(stages[method].mock.calls[0][0].data).not.toHaveProperty("probability");
    });

    it.each([-1, 101, 2.5, NaN, Infinity, "50", ""])("refuses %p", async (probability) => {
      await expect(save[method](probability)).rejects.toThrow();
      expect(stages[method]).not.toHaveBeenCalled();
    });

    it.each([["manager", "Forbidden"], ["user", "Forbidden"], ["partner", "Unauthorized"]])("refuses the role %s", async (role, message) => {
      (mockPrisma.users.findUnique as jest.Mock).mockResolvedValueOnce({ id: "u", role });
      await expect(save[method](40)).rejects.toThrow(message);
      expect(stages[method]).not.toHaveBeenCalled();
    });
  });

  it("is ignored for other types", async () => {
    await createConfigValue("leadType", "A", undefined, 40);
    await updateConfigValue("leadType", "1", "A", undefined, 40);
    expect(mockPrisma.crm_Lead_Types.create).toHaveBeenCalledWith({ data: { name: "A", v: 0 } });
    expect(mockPrisma.crm_Lead_Types.update).toHaveBeenCalledWith({ where: { id: "1" }, data: { name: "A" } });
  });
});

describe("salesStage stage kinds", () => {
  it("creates a sales stage with a stage kind", async () => {
    (mockPrisma.crm_Opportunities_Sales_Stages.create as jest.Mock).mockResolvedValue({});
    await createConfigValue("salesStage", "Qualified Lead", "qualified");
    expect(mockPrisma.crm_Opportunities_Sales_Stages.create).toHaveBeenCalledWith({
      data: { name: "Qualified Lead", v: 0, stage_kind: "qualified" },
    });
  });

  it("ignores stageKind for non-salesStage types", async () => {
    (mockPrisma.crm_Contact_Types.create as jest.Mock).mockResolvedValue({});
    await createConfigValue("contactType", "Investor", "qualified");
    expect(mockPrisma.crm_Contact_Types.create).toHaveBeenCalledWith({
      data: { name: "Investor", v: 0 },
    });
  });

  it("updates a sales stage kind (null clears it)", async () => {
    (mockPrisma.crm_Opportunities_Sales_Stages.update as jest.Mock).mockResolvedValue({});
    await updateConfigValue("salesStage", "id-1", "Qualified Lead", null);
    expect(mockPrisma.crm_Opportunities_Sales_Stages.update).toHaveBeenCalledWith({
      where: { id: "id-1" },
      data: { name: "Qualified Lead", stage_kind: null },
    });
  });

  it("rejects an invalid stage kind", async () => {
    await expect(
      createConfigValue("salesStage", "X", "bogus" as any),
    ).rejects.toThrow();
  });
});
