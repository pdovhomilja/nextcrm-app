"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TipTapEditor } from "@/components/campaigns/TipTapEditor";
import { listErrorText } from "@/lib/list-action-error";
import { generateTemplate } from "@/actions/campaigns/templates/generate-template";

type Template = {
  id: string;
  name: string;
  subject_default: string | null;
  content_html: string;
};

type Props = {
  initialData: {
    template_id?: string;
    content_html?: string;
    subject?: string;
  };
  templates: Template[];
  onNext: (data: {
    template_id?: string;
    content_html: string;
    content_json: object;
    subject: string;
  }) => void;
  onBack: () => void;
};

export function Step2Template({
  initialData,
  templates,
  onNext,
  onBack,
}: Props) {
  const t = useTranslations("CampaignsPage");
  const tError = useTranslations("DataTable");
  const [prompt, setPrompt] = useState("");
  const [subject, setSubject] = useState(initialData.subject ?? "");
  const [html, setHtml] = useState(initialData.content_html ?? "");
  const [json, setJson] = useState<object>({});
  const [selectedTemplateId, setSelectedTemplateId] = useState(
    initialData.template_id ?? ""
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setIsGenerating(true);
    setError("");
    try {
      const result = await generateTemplate(prompt);
      setHtml(result.html);
      setJson(result.json);
      setSubject(result.subject);
    } catch (e: unknown) {
      // A mapped message is shown translated; any other one (a provider's own text) gives the general failure.
      const message = e instanceof Error ? listErrorText(tError, e.message) : "";
      setError(e instanceof Error && message !== e.message ? message : t("wizard.template.generationFailed"));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSelectTemplate = (template: Template) => {
    setSelectedTemplateId(template.id);
    setHtml(template.content_html);
    setSubject(template.subject_default ?? "");
  };

  const handleNext = () => {
    if (!subject.trim()) {
      setError(t("wizard.template.subjectRequired"));
      return;
    }
    if (!html.trim()) {
      setError(t("wizard.template.contentRequired"));
      return;
    }
    onNext({
      template_id: selectedTemplateId || undefined,
      content_html: html,
      content_json: json,
      subject,
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <Tabs defaultValue="ai">
        <TabsList>
          <TabsTrigger value="ai">{t("wizard.template.tabAi")}</TabsTrigger>
          <TabsTrigger value="existing">{t("wizard.template.tabExisting")}</TabsTrigger>
        </TabsList>
        <TabsContent value="ai" className="flex flex-col gap-3 pt-3">
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t("wizard.template.promptPlaceholder")}
            rows={3}
          />
          <Button
            type="button"
            variant="secondary"
            onClick={handleGenerate}
            disabled={isGenerating || !prompt.trim()}
          >
            {isGenerating ? t("wizard.template.generating") : t("wizard.template.generate")}
          </Button>
        </TabsContent>
        <TabsContent value="existing" className="pt-3">
          <div className="flex flex-col gap-1 max-h-48 overflow-y-auto border rounded-md p-2">
            {templates.map((template) => (
              <button
                key={template.id}
                type="button"
                className={`text-start px-3 py-2 rounded text-sm hover:bg-muted ${
                  selectedTemplateId === template.id ? "bg-muted font-medium" : ""
                }`}
                onClick={() => handleSelectTemplate(template)}
              >
                {template.name}
              </button>
            ))}
            {templates.length === 0 && (
              <p className="text-sm text-muted-foreground p-2">
                {t("templates.empty")}
              </p>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <div className="flex flex-col gap-1.5">
        <Label>{t("wizard.template.subject")}</Label>
        <Input
          value={subject}
          onChange={(e) => {
            setSubject(e.target.value);
            setError("");
          }}
          placeholder={t("wizard.template.subjectPlaceholder")}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label>{t("wizard.template.content")}</Label>
        <TipTapEditor
          content={html}
          onChange={(newHtml, newJson) => {
            setHtml(newHtml);
            setJson(newJson);
            setError("");
          }}
        />
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex justify-between">
        <Button variant="outline" onClick={onBack} className="gap-1">
          <span className="rtl:rotate-180">←</span> {t("targets.importDialog.back")}
        </Button>
        <Button onClick={handleNext} className="gap-1">
          {t("targets.importDialog.next")} <span className="rtl:rotate-180">→</span>
        </Button>
      </div>
    </div>
  );
}
