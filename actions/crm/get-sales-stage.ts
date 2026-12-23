import { prismadb } from "@/lib/prisma";

export const getSaleStages = async () => {
  const data = await prismadb.crm_Opportunities_Sales_Stages.findMany({
    // Stages can share a probability or have none (those come last); name keeps the columns in a fixed order.
    orderBy: [{ probability: "asc" }, { name: "asc" }],
  });
  return data;
};
