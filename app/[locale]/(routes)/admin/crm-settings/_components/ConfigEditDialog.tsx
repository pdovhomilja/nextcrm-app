"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { updateConfigValue, type CrmConfigType } from "../_actions/crm-settings";
import { ProbabilityField, parseProbability } from "./ProbabilityField";
import { STAGE_KINDS, type StageKind } from "@/lib/crm/stage-kinds";
import { toast } from "sonner";

const KIND_NONE = "__none__";

interface Props {
  configType: CrmConfigType;
  id: string;
  currentName: string;
  currentStageKind?: string | null;
  currentProbability: number | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

export function ConfigEditDialog({ configType, id, currentName, currentStageKind, currentProbability, open, onOpenChange }: Props) {
  const t = useTranslations("AdminPage.crmSettings");
  const tAdmin = useTranslations("AdminPage");
  const [name, setName] = useState(currentName);
  const [stageKind, setStageKind] = useState<string>(currentStageKind ?? KIND_NONE);
  const [probability, setProbability] = useState(currentProbability?.toString() ?? "");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await updateConfigValue(
        configType,
        id,
        name,
        configType === "salesStage"
          ? (stageKind === KIND_NONE ? null : (stageKind as StageKind))
          : undefined,
        configType === "salesStage" ? parseProbability(probability) : undefined
      );
      toast.success(t("updated"));
      onOpenChange(false);
    } catch {
      toast.error(t("updateFailed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("editTitle")}</DialogTitle></DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="space-y-1">
            <Label htmlFor="edit-name">{t("name")}</Label>
            <Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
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
            <ProbabilityField id="edit-probability" value={probability} onChange={setProbability} />
          )}
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? t("saving") : tAdmin("save")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
