import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** An empty field is a stage without a probability, which is not the same as 0. */
export const parseProbability = (value: string) => (value.trim() === "" ? null : Number(value));

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
}

export function ProbabilityField({ id, value, onChange }: Props) {
  const t = useTranslations("AdminPage.crmSettings");
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{t("probability")}</Label>
      <Input
        id={id}
        type="number"
        min={0}
        max={100}
        step={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={`${id}-hint`}
      />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">{t("probabilityHint")}</p>
    </div>
  );
}
