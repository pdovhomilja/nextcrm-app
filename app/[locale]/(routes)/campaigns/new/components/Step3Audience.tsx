"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { countRecipients } from "@/actions/campaigns/count-recipients";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type TargetList = {
  id: string;
  name: string;
  _count: { targets: number };
};

type Props = {
  initialData: { target_list_ids?: string[] };
  targetLists: TargetList[];
  onNext: (data: { target_list_ids: string[] }) => void;
  onBack: () => void;
};

export function Step3Audience({
  initialData,
  targetLists,
  onNext,
  onBack,
}: Props) {
  const t = useTranslations("CampaignsPage");
  const [selected, setSelected] = useState<Set<string>>(
    new Set(initialData.target_list_ids ?? [])
  );
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  const filtered = targetLists.filter((l) =>
    l.name.toLowerCase().includes(search.toLowerCase())
  );
  // Counted on the server with the rules of the send; null while it is loading.
  const [recipients, setRecipients] = useState<number | null>(null);
  useEffect(() => {
    if (selected.size === 0) return;
    let current = true;
    countRecipients(Array.from(selected)).then(
      (count) => current && setRecipients(count),
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [selected]);

  const toggle = (id: string) => {
    setRecipients(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setError("");
  };

  const handleNext = () => {
    if (selected.size === 0) {
      setError("Select at least one target list");
      return;
    }
    onNext({ target_list_ids: Array.from(selected) });
  };

  return (
    <div className="flex flex-col gap-4 max-w-lg">
      <Input
        placeholder="Search target lists..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="flex flex-col gap-1 max-h-64 overflow-y-auto border rounded-md p-2">
        {filtered.map((l) => (
          <label
            key={l.id}
            className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer"
          >
            <input
              type="checkbox"
              checked={selected.has(l.id)}
              onChange={() => toggle(l.id)}
            />
            <span className="text-sm">{l.name}</span>
            <span className="text-xs text-muted-foreground ms-auto">
              {l._count.targets} targets
            </span>
          </label>
        ))}
        {filtered.length === 0 && (
          <p className="text-sm text-muted-foreground p-2">
            No target lists found.
          </p>
        )}
      </div>
      {selected.size > 0 && (
        <p className="text-sm text-muted-foreground">
          {recipients === null ? "…" : t("audience", { recipients, lists: selected.size })}
        </p>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-between">
        <Button variant="outline" onClick={onBack} className="gap-1">
          <span className="rtl:rotate-180">←</span> Back
        </Button>
        <Button onClick={handleNext} className="gap-1">
          Next <span className="rtl:rotate-180">→</span>
        </Button>
      </div>
    </div>
  );
}
