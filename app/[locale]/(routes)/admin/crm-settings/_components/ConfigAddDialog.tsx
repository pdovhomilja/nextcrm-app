"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createConfigValue, type CrmConfigType } from "../_actions/crm-settings";
import { ProbabilityField, parseProbability } from "./ProbabilityField";
import { STAGE_KINDS, type StageKind } from "@/lib/crm/stage-kinds";
import { toast } from "sonner";

const KIND_NONE = "__none__";

interface Props {
  configType: CrmConfigType;
}

export function ConfigAddDialog({ configType }: Props) {
  const t = useTranslations("AdminPage.crmSettings");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [stageKind, setStageKind] = useState<string>(KIND_NONE);
  const [probability, setProbability] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await createConfigValue(
        configType,
        name,
        configType === "salesStage"
          ? (stageKind === KIND_NONE ? null : (stageKind as StageKind))
          : undefined,
        configType === "salesStage" ? parseProbability(probability) : undefined
      );
      toast.success(t(`added.${configType}`));
      setName("");
      setStageKind(KIND_NONE);
      setProbability("");
      setOpen(false);
    } catch {
      toast.error(t("addFailed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Plus className="h-4 w-4 me-1" /> {t(`add.${configType}`)}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(`add.${configType}`)}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="space-y-1">
            <Label htmlFor="name">{t("name")}</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
          </div>
          {configType === "salesStage" && (
            <div className="space-y-1">
              <Label>{t("stageKind")}</Label>
              <Select value={stageKind} onValueChange={setStageKind}>
                <SelectTrigger>
                  <SelectValue placeholder={t("noStageKind")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={KIND_NONE}>{t("noStageKind")}</SelectItem>
                  {STAGE_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>{t(`stageKinds.${k}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {configType === "salesStage" && (
            <ProbabilityField id="probability" value={probability} onChange={setProbability} />
          )}
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? t("adding") : t("submitAdd")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
