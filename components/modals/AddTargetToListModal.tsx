"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { getTargets } from "@/actions/crm/get-targets";
import { addTargetsToList } from "@/actions/crm/target-lists/add-targets-to-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useTranslations } from "next-intl";
import { listErrorText } from "@/lib/list-action-error";

interface Target {
  id: string;
  first_name: string | null;
  last_name: string;
  email: string | null;
  company: string | null;
}

interface AddTargetToListModalProps {
  targetListId: string;
  existingTargetIds: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const AddTargetToListModal = ({
  targetListId,
  existingTargetIds,
  open,
  onOpenChange,
}: AddTargetToListModalProps) => {
  const router = useRouter();
  const t = useTranslations("CampaignsPage.targetLists");
  const tTable = useTranslations("DataTable");
  const tCommon = useTranslations("Common");
  const [allTargets, setAllTargets] = useState<Target[]>([]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, startFetching] = useTransition();

  useEffect(() => {
    if (!open) return;
    startFetching(async () => {
      try {
        setAllTargets(await getTargets());
      } catch {
        toast.error(t("add.loadFailed"));
      }
    });
  }, [open, t]);

  const targets = allTargets.filter((target) => !existingTargetIds.includes(target.id));

  const filtered = targets.filter((target) => {
    const q = search.toLowerCase();
    return (
      target.first_name?.toLowerCase().includes(q) ||
      target.last_name?.toLowerCase().includes(q) ||
      target.email?.toLowerCase().includes(q) ||
      target.company?.toLowerCase().includes(q)
    );
  });

  const toggle = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((target) => selected.includes(target.id));
  const someFilteredSelected = filtered.some((target) => selected.includes(target.id));

  const toggleAll = () => {
    if (allFilteredSelected) {
      setSelected((prev) => prev.filter((id) => !filtered.some((target) => target.id === id)));
    } else {
      const newIds = filtered.map((target) => target.id);
      setSelected((prev) => Array.from(new Set([...prev, ...newIds])));
    }
  };

  const handleSubmit = async () => {
    if (selected.length === 0) return;
    setIsLoading(true);
    const result = await addTargetsToList(targetListId, selected);
    setIsLoading(false);
    if (result.error) {
      toast.error(listErrorText(tTable, result.error));
      return;
    }
    toast.success(t("add.added", { count: selected.length }));
    setSelected([]);
    setSearch("");
    onOpenChange(false);
    router.refresh();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("add.title")}</DialogTitle>
          <DialogDescription>
            {t("add.description")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input
            placeholder={t("add.searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            disabled={isFetching}
          />
          {!isFetching && filtered.length > 0 && (
            <div
              className="flex items-center space-x-3 rounded-md px-2 py-1.5 hover:bg-accent cursor-pointer"
              onClick={toggleAll}
            >
              <Checkbox
                checked={allFilteredSelected ? true : someFilteredSelected ? "indeterminate" : false}
                onCheckedChange={toggleAll}
              />
              <span className="text-sm font-medium">{t("add.selectAll", { count: filtered.length })}</span>
            </div>
          )}
          <ScrollArea className="h-72 rounded-md border p-2">
            {isFetching ? (
              <p className="text-sm text-muted-foreground p-2">{t("add.loading")}</p>
            ) : filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground p-2">{t("add.empty")}</p>
            ) : (
              <div className="space-y-1">
                {filtered.map((target) => (
                  <div
                    key={target.id}
                    className="flex items-center space-x-3 rounded-md px-2 py-1.5 hover:bg-accent cursor-pointer"
                    onClick={() => toggle(target.id)}
                  >
                    <Checkbox
                      checked={selected.includes(target.id)}
                      onCheckedChange={() => toggle(target.id)}
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">
                        {target.first_name} {target.last_name}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {target.email || target.company || t("noContactInfo")}
                      </p>
                    </div>
                    {target.company && (
                      <span className="text-xs text-muted-foreground shrink-0">{target.company}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
          {selected.length > 0 && (
            <p className="text-xs text-muted-foreground">{t("add.selected", { count: selected.length })}</p>
          )}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isLoading}
          >
            {tCommon("cancel")}
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isLoading || selected.length === 0}
          >
            {isLoading ? t("add.adding") : t("add.submit", { count: selected.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AddTargetToListModal;
