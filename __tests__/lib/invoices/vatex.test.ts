import { vatTreatmentSchema } from "@/types/invoice";

const accepted = (vatexCode: string) => vatTreatmentSchema.safeParse({ vatexCode }).success;

it("accepts the codes of the VATEX list only (BR-CL-22)", () => {
  for (const code of ["VATEX-EU-79-C", "VATEX-EU-132-1B", "VATEX-EU-AE", "VATEX-FR-FRANCHISE", "VATEX-ES-IPSI8"]) {
    expect([code, accepted(code)]).toEqual([code, true]);
  }
  for (const code of ["VATEX-EU-135-1A", "VATEX-EU-EA", "VATEX-EU-132-1", "VATEX-EU-AE ", "VATEX-", "EU-AE", "vatex-eu-ae"]) {
    expect([code, accepted(code)]).toEqual([code, false]);
  }
});
