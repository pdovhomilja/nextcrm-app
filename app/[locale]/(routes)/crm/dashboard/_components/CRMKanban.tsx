"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Decimal } from "@prisma/client/runtime/client";
import { formatCurrency } from "@/lib/currency-format";
import { appLocale, intlLocale } from "@/i18n/intl-locale";
import { formatInAppTimeZone } from "@/i18n/time-zone";
import { listErrorText } from "@/lib/list-action-error";
import { useRouter } from "next/navigation";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import {
  DndContext,
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  useDroppable,
  DragStartEvent,
  DragEndEvent,
  DragOverEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import {
  crm_Opportunities,
  crm_Opportunities_Sales_Stages,
} from "@prisma/client";

import { DotsHorizontalIcon, PlusCircledIcon } from "@radix-ui/react-icons";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Card, CardContent, CardFooter, CardTitle } from "@/components/ui/card";

import { NewOpportunityForm } from "../../opportunities/components/NewOpportunityForm";
import { setInactiveOpportunity } from "@/actions/crm/opportunity/dashboard/set-inactive";
import { markOpportunityWon } from "@/actions/crm/opportunities/mark-opportunity-won";
import { updateOpportunity } from "@/actions/crm/opportunities/update-opportunity";
import { isQualifiedStage } from "@/lib/crm/stage-kind";
import { daysInStage } from "@/lib/crm/days-in-stage";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";

interface CRMKanbanProps {
  salesStages: crm_Opportunities_Sales_Stages[];
  opportunities: crm_Opportunities[];
  crmData: any;
}

type Column = crm_Opportunities_Sales_Stages & {
  opportunities: crm_Opportunities[];
};

function initColumns(
  opps: crm_Opportunities[],
  stages: crm_Opportunities_Sales_Stages[]
): Column[] {
  return stages.map((stage) => ({
    ...stage,
    opportunities: opps.filter(
      (o: any) => o.sales_stage === stage.id && o.status === "ACTIVE"
    ),
  }));
}

// Draggable Opportunity Card
function OpportunityCard({ opportunity, router, onThumbsDown, onWon }: any) {
  const t = useTranslations("CrmDashboardPage");
  const tCols = useTranslations("DataTable.columns");
  const tTable = useTranslations("DataTable");
  const tActions = useTranslations("DataTable.actions");
  const locale = intlLocale(appLocale(useLocale()));
  const [saving, setSaving] = useState(false);
  const days = daysInStage(opportunity);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: opportunity.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <Card
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className="my-2 w-full cursor-grab active:cursor-grabbing"
    >
      <CardTitle className="p-2 text-sm">
        <div className="flex justify-between p-2">
          <span className="font-bold">{opportunity.name}</span>
          <div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <DotsHorizontalIcon className="w-4 h-4 text-slate-600" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-[160px]">
                <DropdownMenuItem
                  onClick={() =>
                    router.push(`/crm/opportunities/${opportunity.id}`)
                  }
                >
                  {tActions("view")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardTitle>
      <CardContent className="text-xs text-muted-foreground">
        <div className="flex flex-col space-y-1">
          <div className="overflow-hidden">
            <HoverCard>
              <HoverCardTrigger>
                {opportunity.description?.substring(0, 200)}
              </HoverCardTrigger>
              <HoverCardContent className="overflow-hidden">
                {opportunity.description}
              </HoverCardContent>
            </HoverCard>
          </div>
          <div className="space-x-1">
            <span>{tCols("budget")}:</span>
            <span>{opportunity.budget != null ? formatCurrency(new Decimal(opportunity.budget.toString()), opportunity.currency ?? "USD", locale) : ""}</span>
          </div>
          <div className="space-x-1">
            <span>{tCols("expectedClose")}:</span>
            <span
              className={
                opportunity.close_date &&
                new Date(opportunity.close_date) < new Date()
                  ? "text-red-500"
                  : ""
              }
            >
              {formatInAppTimeZone(opportunity.close_date ?? new Date(), "YYYY-MM-DD")}
            </span>
          </div>
          <div className="space-x-1">
            <span>{tCols("daysInStage")}:</span>
            <span>{days === "unknown" ? tTable("unknown") : days}</span>
          </div>
        </div>
      </CardContent>
      <CardFooter className="flex justify-between">
        <div className="flex text-xs items-center gap-2">
          <Avatar className="w-6 h-6">
            <AvatarImage
              src={
                opportunity.assigned_to_user?.avatar
                  ? opportunity.assigned_to_user.avatar
                  : "/images/nouser.png"
              }
            />
          </Avatar>
          <span className="text-xs">{opportunity.assigned_to_user?.name}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            aria-label={t("markWon")}
            title={t("markWon")}
            disabled={saving}
            // The card starts a drag on Enter and Space.
            onKeyDown={(e) => e.stopPropagation()}
            onClick={async () => {
              setSaving(true);
              await onWon(opportunity.id);
              setSaving(false);
            }}
          >
            <ThumbsUp className="w-4 h-4 text-green-600" />
          </Button>
          <ThumbsDown
            className="w-4 h-4 text-red-500"
            onClick={() => onThumbsDown(opportunity.id)}
          />
        </div>
      </CardFooter>
    </Card>
  );
}

// Droppable zone inside each column — same pattern as DroppableColumn in Kanban.tsx
function DroppableStage({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className="min-h-[50px]">
      {children}
    </div>
  );
}

const CRMKanban = ({
  salesStages,
  opportunities: data,
  crmData,
}: CRMKanbanProps) => {
  const router = useRouter();
  const t = useTranslations("CrmDashboardPage");
  const tCols = useTranslations("DataTable.columns");
  const tCommon = useTranslations("Common");
  const tTable = useTranslations("DataTable");
  const locale = intlLocale(appLocale(useLocale()));

  const [selectedStage, setSelectedStage] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const serverDataRef = useRef(data);
  const [columns, setColumns] = useState<Column[]>(() =>
    initColumns(data, salesStages)
  );
  const columnsRef = useRef<Column[]>(columns);
  columnsRef.current = columns;

  const [activeOpportunity, setActiveOpportunity] =
    useState<crm_Opportunities | null>(null);
  const origStageIdRef = useRef<string | null>(null);
  const origIndexRef = useRef(0);
  const draggedIdRef = useRef<string | null>(null);
  // Moves saved since the last server data, which still has the stage before them.
  const savedStagesRef = useRef(new Map<string, string>());

  const { accounts, contacts, saleTypes, saleStages, campaigns, currencies } = crmData;

  // Sync from server (e.g. after onThumbsDown router.refresh()) — only when not dragging
  const syncFromServer = () => {
    if (serverDataRef.current !== data && draggedIdRef.current === null) {
      serverDataRef.current = data;
      savedStagesRef.current.clear();
      setColumns(initColumns(data, salesStages));
    }
  };
  useEffect(syncFromServer, [data, salesStages]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragStart = (event: DragStartEvent) => {
    const { active } = event;
    const activeId = active.id as string;
    draggedIdRef.current = activeId;
    for (const col of columnsRef.current) {
      const index = col.opportunities.findIndex((o) => o.id === activeId);
      if (index !== -1) {
        setActiveOpportunity(col.opportunities[index]);
        origStageIdRef.current = col.id;
        origIndexRef.current = index;
        break;
      }
    }
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) return;
    const activeId = active.id as string;
    const overId = over.id as string;
    if (activeId === overId) return;

    const current = columnsRef.current;

    // Find source column and opportunity index
    let fromColIdx = -1,
      fromOppIdx = -1;
    for (let i = 0; i < current.length; i++) {
      const idx = current[i].opportunities.findIndex((o) => o.id === activeId);
      if (idx !== -1) {
        fromColIdx = i;
        fromOppIdx = idx;
        break;
      }
    }
    if (fromColIdx === -1) return;

    // Determine destination — overId is either a stage ID or an opportunity ID
    let toColIdx = current.findIndex((c) => c.id === overId);
    let toOppIdx = 0;
    const isOverColumn = toColIdx !== -1;

    if (!isOverColumn) {
      for (let i = 0; i < current.length; i++) {
        const idx = current[i].opportunities.findIndex((o) => o.id === overId);
        if (idx !== -1) {
          toColIdx = i;
          toOppIdx = idx;
          break;
        }
      }
    } else {
      toOppIdx = current[toColIdx].opportunities.length;
    }

    if (toColIdx === -1) return;
    if (fromColIdx === toColIdx) return;

    const newColumns = current.map((c) => ({
      ...c,
      opportunities: [...c.opportunities],
    }));
    const [movedOpp] = newColumns[fromColIdx].opportunities.splice(
      fromOppIdx,
      1
    );
    // A copy: the card is still the object of the server data, which must keep the saved stage.
    newColumns[toColIdx].opportunities.splice(toOppIdx, 0, {
      ...movedOpp,
      sales_stage: newColumns[toColIdx].id,
    });
    columnsRef.current = newColumns;
    setColumns(newColumns);
  };

  // Moves only this card: others may have been dragged while a save was running.
  const putCard = (id: string, stageId: string, index: number) => {
    const card = columnsRef.current.flatMap((c) => c.opportunities).find((o) => o.id === id);
    if (!card) return;
    const newColumns = columnsRef.current.map((c) => ({
      ...c,
      opportunities: c.opportunities.filter((o) => o.id !== id),
    }));
    newColumns
      .find((c) => c.id === stageId)
      ?.opportunities.splice(index, 0, { ...card, sales_stage: stageId });
    columnsRef.current = newColumns;
    setColumns(newColumns);
  };

  const handleDragCancel = () => {
    const id = draggedIdRef.current;
    draggedIdRef.current = null;
    setActiveOpportunity(null);
    if (id !== null && origStageIdRef.current !== null) {
      putCard(id, origStageIdRef.current, origIndexRef.current);
    }
    syncFromServer();
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    draggedIdRef.current = null;
    const { active } = event;
    setActiveOpportunity(null);

    const activeId = active.id as string;
    const current = columnsRef.current;

    // Find where the opportunity ended up after handleDragOver moves
    let curColIdx = -1;
    for (let i = 0; i < current.length; i++) {
      if (current[i].opportunities.find((o) => o.id === activeId)) {
        curColIdx = i;
        break;
      }
    }
    if (curColIdx === -1) return;

    const curStageId = current[curColIdx].id;
    const origStageId = origStageIdRef.current;
    const origIndex = origIndexRef.current;

    if (origStageId === null || origStageId === curStageId) {
      // Nothing to save, so no answer will bring the server data that arrived during the drag.
      syncFromServer();
      return;
    }

    const putBack = () => {
      const storedStageId =
        savedStagesRef.current.get(activeId) ??
        serverDataRef.current.find((o) => o.id === activeId)?.sales_stage ??
        origStageId;
      // The user holds the card again: dropping it has to be compared with the stored stage.
      if (draggedIdRef.current === activeId) origStageIdRef.current = storedStageId;
      const column = columnsRef.current.find((c) => c.id === curStageId);
      if (!column?.opportunities.some((o) => o.id === activeId)) return;
      putCard(activeId, storedStageId, origIndex);
    };

    try {
      const result = await updateOpportunity({
        id: activeId,
        sales_stage: curStageId,
      });
      if (result?.error) {
        toast.error(listErrorText(tTable, result.error));
        putBack();
        // The move can be saved and still answer with an error, when only the event after it failed.
        router.refresh();
      } else {
        savedStagesRef.current.set(activeId, curStageId);
        toast.success(t("stageChanged"));
      }
    } catch (error) {
      console.log(error);
      toast.error(tCommon("somethingWentWrong"));
      // No refresh: without a connection it would replace the board with the browser's error page.
      putBack();
    }
  };

  const onThumbsDown = async (opportunityId: string) => {
    try {
      await setInactiveOpportunity(opportunityId);
      toast.success(t("setInactive"));
    } catch (error) {
      console.log(error);
    } finally {
      router.refresh();
    }
  };

  const onWon = async (opportunityId: string) => {
    try {
      const result = await markOpportunityWon(opportunityId);
      if (result.error) toast.error(listErrorText(tTable, result.error));
      else toast.success(t("setWon"));
    } catch (error) {
      console.log(error);
      toast.error(tCommon("somethingWentWrong"));
    } finally {
      router.refresh();
    }
  };

  // Won and lost opportunities come from server data (updated via router.refresh)
  const wonOpportunities = data.filter((o) => o.status === "CLOSED");
  const lostOpportunities = data.filter(
    (o: any) => o.status === "INACTIVE"
  );

  return (
    <>
      <Dialog open={isDialogOpen} onOpenChange={() => setIsDialogOpen(false)}>
        <DialogContent className="min-w-[1000px] py-10 overflow-auto">
          <NewOpportunityForm
            accounts={accounts}
            contacts={contacts}
            salesType={saleTypes}
            saleStages={saleStages}
            campaigns={campaigns}
            currencies={(currencies ?? []).map((c: any) => ({ code: c.code, name: c.name, symbol: c.symbol }))}
            selectedStage={selectedStage}
            onDialogClose={() => setIsDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <div className="flex w-full h-full overflow-x-auto">
          {columns.map((col) => (
            <Card
              key={col.id}
              className="mx-1 w-full min-w-[300px] overflow-hidden pb-10"
            >
              <CardTitle className="flex gap-2 p-3 justify-between">
                <span className="text-sm font-bold">{col.name}</span>
                {/* A new deal has no approved quote, so it cannot start in a qualified stage. */}
                {!isQualifiedStage(col) && (
                  <PlusCircledIcon
                    className="w-5 h-5 cursor-pointer"
                    onClick={() => {
                      setSelectedStage(col.id);
                      setIsDialogOpen(true);
                    }}
                  />
                )}
              </CardTitle>
              <CardContent className="w-full h-full overflow-y-auto">
                <SortableContext
                  items={col.opportunities.map((o) => o.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <DroppableStage id={col.id}>
                    {col.opportunities.map((opportunity) => (
                      <OpportunityCard
                        key={opportunity.id}
                        opportunity={opportunity}
                        router={router}
                        onThumbsDown={onThumbsDown}
                        onWon={onWon}
                      />
                    ))}
                  </DroppableStage>
                </SortableContext>
              </CardContent>
            </Card>
          ))}

          {/* Won Opportunities Column */}
          <Card className="mx-1 w-full min-w-[300px] overflow-hidden pb-10">
            <CardTitle className="flex gap-2 p-3 justify-between">
              <span className="text-sm font-bold">{t("won")}</span>
            </CardTitle>
            <CardContent className="w-full h-full overflow-y-scroll space-y-2">
              {wonOpportunities.map((opportunity) => (
                <Card key={opportunity.id}>
                  <CardTitle className="p-2 text-sm">
                    <span className="font-bold">{opportunity.name}</span>
                  </CardTitle>
                  <CardContent className="text-xs text-muted-foreground">
                    <div className="flex flex-col space-y-1">
                      <div>{opportunity.description?.substring(0, 200)}</div>
                      <div className="space-x-1">
                        <span>{tCols("budget")}:</span>
                        <span>{formatCurrency(new Decimal(opportunity.budget.toString()), opportunity.currency ?? "USD", locale)}</span>
                      </div>
                      {opportunity.close_date && (
                        <div className="space-x-1">
                          <span>{t("wonOn")}:</span>
                          <span>{formatInAppTimeZone(opportunity.close_date, "YYYY-MM-DD")}</span>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </CardContent>
          </Card>

          {/* Lost Opportunities Column */}
          <Card className="mx-1 w-full min-w-[300px] overflow-hidden pb-10">
            <CardTitle className="flex gap-2 p-3 justify-between">
              <span className="text-sm font-bold">{t("lost")}</span>
            </CardTitle>
            <CardContent className="w-full h-full overflow-y-scroll space-y-2">
              {lostOpportunities.map((opportunity: any, index: number) => (
                <Card key={index}>
                  <CardTitle className="p-2 text-sm">
                    <span className="font-bold">{opportunity?.name}</span>
                  </CardTitle>
                  <CardContent className="text-xs text-muted-foreground">
                    <div className="flex flex-col space-y-1">
                      <div>{opportunity.description?.substring(0, 200)}</div>
                      <div className="space-x-1">
                        <span>{tCols("budget")}:</span>
                        <span>{opportunity.budget != null ? formatCurrency(new Decimal(opportunity.budget.toString()), opportunity.currency ?? "USD", locale) : ""}</span>
                      </div>
                      <div className="space-x-1">
                        <span>{tCols("expectedClose")}:</span>
                        <span
                          className={
                            opportunity.close_date &&
                            new Date(opportunity.close_date) < new Date()
                              ? "text-red-500"
                              : ""
                          }
                        >
                          {formatInAppTimeZone(opportunity.close_date ?? new Date(), "YYYY-MM-DD")}
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </CardContent>
          </Card>
        </div>

        <DragOverlay>
          {activeOpportunity ? (
            <Card className="my-2 w-[280px] opacity-80 bg-white shadow-lg">
              <CardTitle className="p-2 text-sm">
                <div className="flex justify-between p-2">
                  <span className="font-bold">{activeOpportunity.name}</span>
                </div>
              </CardTitle>
            </Card>
          ) : null}
        </DragOverlay>
      </DndContext>
    </>
  );
};

export default CRMKanban;
